import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { WebSocket } from 'ws';
import { createPulseApp } from '../src/app.js';
import { PulseWebSocketHub } from '../src/ws/wsHub.js';

function signWalletAuth(kp: Keypair, message: string): string {
  const sigBytes = nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey);
  return bs58.encode(sigBytes);
}

test('full Pulse backend lifecycle, auth, security guards, settlement, refunds, and WebSocket sync', async () => {
  const { app, oracle, engine, authService } = createPulseApp({ startLoops: false });
  const server = http.createServer(app);
  const wsHub = new PulseWebSocketHub(server, engine, oracle);

  const adminKp = await Keypair.generate();
  const traderUpKp = await Keypair.generate();
  const traderDownKp = await Keypair.generate();
  authService.addAdminWallet(adminKp.publicKey.toBase58());

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Inject fresh Pyth oracle ticks for SOL
    const nowSec = Math.floor(Date.now() / 1000);
    oracle.setPriceForTest('SOL', 180.0, 0.08, nowSec);

    const authenticate = async (kp: Keypair) => {
      const walletAddress = kp.publicKey.toBase58();
      const nonceRes = await fetch(`${baseUrl}/api/auth/nonce`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletAddress }),
      });
      assert.equal(nonceRes.status, 200);
      const { nonce, message } = (await nonceRes.json()) as { nonce: string; message: string };

      const signature = signWalletAuth(kp, message);
      const verifyRes = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletAddress, nonce, signature }),
      });
      assert.equal(verifyRes.status, 200);
      const { token } = (await verifyRes.json()) as { token: string };

      // Replay with same nonce must fail
      const replayRes = await fetch(`${baseUrl}/api/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletAddress, nonce, signature }),
      });
      assert.equal(replayRes.status, 401);
      return token;
    };

    const adminToken = await authenticate(adminKp);
    const upToken = await authenticate(traderUpKp);
    const downToken = await authenticate(traderDownKp);

    // Connect WebSocket client and wait for sync:init
    const wsEvents: string[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.on('message', (data) => {
        const parsed = JSON.parse(data.toString()) as { type: string };
        wsEvents.push(parsed.type);
        if (parsed.type === 'sync:init') resolve();
      });
      ws.on('error', reject);
    });

    // 1. Create a new market
    const createRes = await fetch(`${baseUrl}/api/markets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        question: 'Integration Test: Will SOL/USD close above $180.00?',
        description: 'Automated test market verifying deterministic settlement.',
        category: 'CRYPTO_PRICE',
        marketType: 'UP_DOWN',
        assetSymbol: 'SOL',
        durationSeconds: 300,
        resolutionMethodology: 'Resolves UP if SOL > $180.00 at close.',
      }),
    });
    assert.equal(createRes.status, 201);
    const { market: createdMarket } = (await createRes.json()) as {
      market: { id: string; dataOrigin: string; oracleVerified: boolean };
    };
    assert.equal(createdMarket.dataOrigin, 'LIVE_PROTOCOL');
    assert.equal(createdMarket.oracleVerified, true);

    const statsRes = await fetch(`${baseUrl}/api/stats`);
    assert.equal(statsRes.status, 200);
    const statsJson = (await statsRes.json()) as {
      stats: { oracleHealth: { status: string } };
    };
    assert.equal(statsJson.stats.oracleHealth.status, 'LIVE');

    // 2. Participate UP & DOWN with idempotency check
    const idemKeyUp = 'test-idem-up-0001';
    const partUp1 = await fetch(`${baseUrl}/api/markets/${createdMarket.id}/participate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${upToken}`,
      },
      body: JSON.stringify({ side: 'UP', amount: 200, idempotencyKey: idemKeyUp }),
    });
    assert.equal(partUp1.status, 201);

    // Duplicate submission with same idempotencyKey deduplicates safely
    const partUpDup = await fetch(`${baseUrl}/api/markets/${createdMarket.id}/participate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${upToken}`,
      },
      body: JSON.stringify({ side: 'UP', amount: 200, idempotencyKey: idemKeyUp }),
    });
    assert.equal(partUpDup.status, 200);
    const dupJson = (await partUpDup.json()) as { deduplicated: boolean };
    assert.equal(dupJson.deduplicated, true);

    const partDown = await fetch(`${baseUrl}/api/markets/${createdMarket.id}/participate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${downToken}`,
      },
      body: JSON.stringify({ side: 'DOWN', amount: 200, idempotencyKey: 'test-idem-down-0001' }),
    });
    assert.equal(partDown.status, 201);

    // 3. Invalid amount rejected
    const badAmount = await fetch(`${baseUrl}/api/markets/${createdMarket.id}/participate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${upToken}`,
      },
      body: JSON.stringify({ side: 'UP', amount: -10, idempotencyKey: 'test-idem-bad-0001' }),
    });
    assert.equal(badAmount.status, 400);

    // 4. Unauthorized resolution rejected with 403
    const unauthResolve = await fetch(`${baseUrl}/api/markets/${createdMarket.id}/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${upToken}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(unauthResolve.status, 403);

    // 5. Lock market and reject post-closure participation
    engine.lockMarket(createdMarket.id);
    const closedPart = await fetch(`${baseUrl}/api/markets/${createdMarket.id}/participate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${upToken}`,
      },
      body: JSON.stringify({ side: 'UP', amount: 50, idempotencyKey: 'test-idem-closed-0001' }),
    });
    assert.equal(closedPart.status, 400);

    // 6. Authorized resolution at higher Pyth price -> UP wins
    oracle.setPriceForTest('SOL', 185.0, 0.08, Math.floor(Date.now() / 1000));
    const resolveRes = await fetch(`${baseUrl}/api/markets/${createdMarket.id}/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(resolveRes.status, 200);
    const resolvedJson = (await resolveRes.json()) as {
      market: { status: string; outcome: string; settled: boolean };
    };
    assert.equal(resolvedJson.market.status, 'RESOLVED');
    assert.equal(resolvedJson.market.outcome, 'UP');
    assert.equal(resolvedJson.market.settled, true);

    // 7. Double settlement prevented
    const doubleResolve = await fetch(`${baseUrl}/api/markets/${createdMarket.id}/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(doubleResolve.status, 409);

    // 8. Verify portfolio balance updated accurately:
    // Started 1000 - 200 = 800. Total pool 400 * 0.98 = 392 payout => 1192.
    const upPortfolioRes = await fetch(`${baseUrl}/api/portfolio`, {
      headers: { Authorization: `Bearer ${upToken}` },
    });
    const upPortfolio = (await upPortfolioRes.json()) as {
      profile: { simulatedBalance: number; winCount: number };
    };
    assert.equal(upPortfolio.profile.simulatedBalance, 1192);
    assert.equal(upPortfolio.profile.winCount, 1);

    // 9. Cancellation and 100% refund flow
    const cancelMarket = engine.createMarket({
      question: 'Refund Test: Will SOL/USD exceed $185?',
      description: 'Market created to verify refund accounting.',
      category: 'CRYPTO_PRICE',
      marketType: 'UP_DOWN',
      assetSymbol: 'SOL',
      durationSeconds: 300,
      resolutionMethodology: 'Refunded on cancellation.',
      creatorWallet: adminKp.publicKey.toBase58(),
    });
    engine.participate({
      marketId: cancelMarket.id,
      walletAddress: traderDownKp.publicKey.toBase58(),
      side: 'DOWN',
      amount: 100,
      idempotencyKey: 'refund-test-001',
    });
    const refunded = engine.cancelAndRefund(cancelMarket.id, 'Test cancellation');
    assert.equal(refunded.status, 'REFUNDED');
    const downProfile = engine.getOrCreateProfile(traderDownKp.publicKey.toBase58());
    // 1000 - 200 (lost) - 100 (refunded back +100) = 800
    assert.equal(downProfile.simulatedBalance, 800);

    // Verify WebSocket received live broadcasts
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(wsEvents.includes('sync:init'));
    assert.ok(wsEvents.includes('market:created'));
    assert.ok(wsEvents.includes('market:resolved'));
    ws.close();
  } finally {
    wsHub.close();
    server.close();
  }
});

test('exchange market-data REST candles across timeframes, validation, and live WS kline stream', async () => {
  const { app, oracle, exchangeData, engine } = createPulseApp({ startLoops: false });
  const server = http.createServer(app);
  const wsHub = new PulseWebSocketHub(server, engine, oracle, exchangeData);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Historical OHLCV candles for 1m and 15m must have matching interval deltas
    const res1m = await fetch(`${baseUrl}/api/market-data/SOL/candles?timeframe=1m&limit=60`);
    assert.equal(res1m.status, 200);
    const data1m = (await res1m.json()) as {
      timeframe: string;
      candles: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>;
      ticker24h: { high24h: number; low24h: number; volume24h: number };
      source: string;
    };
    assert.equal(data1m.timeframe, '1m');
    assert.ok(data1m.candles.length >= 30);
    assert.equal(data1m.candles[1].time - data1m.candles[0].time, 60);
    assert.ok(data1m.ticker24h.high24h >= data1m.ticker24h.low24h);

    const res15m = await fetch(`${baseUrl}/api/market-data/SOL/candles?timeframe=15m&limit=60`);
    assert.equal(res15m.status, 200);
    const data15m = (await res15m.json()) as {
      timeframe: string;
      candles: Array<{ time: number }>;
    };
    assert.equal(data15m.timeframe, '15m');
    assert.ok(data15m.candles.length >= 30);
    assert.equal(data15m.candles[1].time - data15m.candles[0].time, 900);

    // 2. Reject invalid timeframe / asset
    const badTf = await fetch(`${baseUrl}/api/market-data/SOL/candles?timeframe=2m`);
    assert.equal(badTf.status, 400);
    const badAsset = await fetch(`${baseUrl}/api/market-data/INVALID/candles?timeframe=1m`);
    assert.equal(badAsset.status, 400);

    // 3. Subscribe stream endpoint & live Binance WebSocket broadcast
    exchangeData.start();
    const subRes = await fetch(`${baseUrl}/api/market-data/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetSymbol: 'SOL', timeframe: '1m' }),
    });
    assert.equal(subRes.status, 200);

    const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
    const gotKline = await new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), 6000);
      ws.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString()) as {
          type: string;
          payload?: { assetSymbol?: string; candle?: { close?: number } };
        };
        if (parsed.type === 'exchange:kline' && parsed.payload?.candle?.close) {
          clearTimeout(timeout);
          resolve(true);
        }
      });
    });
    assert.equal(gotKline, true, 'Expected live exchange:kline WebSocket broadcast from Binance');
    ws.close();
  } finally {
    exchangeData.stop();
    wsHub.close();
    server.closeAllConnections?.();
    server.close();
  }
});
