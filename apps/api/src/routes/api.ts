import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  authNonceSchema,
  authVerifySchema,
  createMarketSchema,
  faucetSchema,
  klineSubscribeSchema,
  participateSchema,
  preferencesSchema,
  PYTH_FEEDS,
  resolveMarketSchema,
  type Timeframe,
} from '../../../../packages/shared/src/index.js';
import type { AuthService } from '../services/authService.js';
import type { ExchangeMarketDataService } from '../services/exchangeMarketData.js';
import { HttpError, type MarketEngine } from '../services/marketEngine.js';
import type { PythOracleService } from '../services/pythOracle.js';
import {
  authRateLimiter,
  optionalAuth,
  requireAdmin,
  requireAuth,
  writeRateLimiter,
  type AuthenticatedRequest,
} from '../middleware/security.js';

const ALLOWED_TIMEFRAMES = new Set<Timeframe>(['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w']);

function parseOrThrow<T>(schema: { safeParse: (d: unknown) => { success: boolean; data?: T; error?: { issues: Array<{ message: string }> } } }, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success || !result.data) {
    const msg = result.error?.issues.map((i) => i.message).join('; ') || 'Validation error';
    throw new HttpError(400, msg);
  }
  return result.data;
}

export function createApiRouter(
  engine: MarketEngine,
  oracle: PythOracleService,
  authService: AuthService,
  exchangeData?: ExchangeMarketDataService,
): Router {
  const router = Router();

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'pulse-api',
      cluster: process.env.SOLANA_CLUSTER || 'devnet',
      serverTime: Date.now(),
      prices: oracle.getLatestSnapshot(),
      exchangeWs: exchangeData?.getHealth() ?? null,
    });
  });

  // Authentication endpoints
  router.post('/auth/nonce', authRateLimiter, (req: Request, res: Response) => {
    const body = parseOrThrow(authNonceSchema, req.body);
    try {
      const challenge = authService.issueNonce(body.walletAddress);
      res.json(challenge);
    } catch (err) {
      throw new HttpError(400, err instanceof Error ? err.message : 'Invalid wallet address');
    }
  });

  router.post('/auth/verify', authRateLimiter, (req: Request, res: Response) => {
    const body = parseOrThrow(authVerifySchema, req.body);
    try {
      const { token, session } = authService.verifyWalletSignature(
        body.walletAddress,
        body.nonce,
        body.signature,
      );
      const profile = engine.getOrCreateProfile(session.walletAddress);
      res.json({
        token,
        session,
        profile,
      });
    } catch (err) {
      throw new HttpError(401, err instanceof Error ? err.message : 'Signature verification failed');
    }
  });

  router.get('/auth/session', requireAuth(authService), (req: AuthenticatedRequest, res: Response) => {
    const profile = engine.getOrCreateProfile(req.session!.walletAddress);
    res.json({
      session: req.session,
      profile,
    });
  });

  // Platform telemetry & prices
  router.get('/stats', (_req: Request, res: Response) => {
    res.json({
      stats: engine.getPlatformStats(),
      prices: oracle.getLatestSnapshot(),
      exchangeWs: exchangeData?.getHealth() ?? null,
    });
  });

  router.post('/oracle/retry', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      await oracle.fetchLatestFromHermes();
      res.json({
        oracleHealth: oracle.getOracleHealth(),
        prices: oracle.getLatestSnapshot(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/prices/:asset/history', (req: Request, res: Response) => {
    const asset = String(req.params.asset || '').toUpperCase();
    if (!(asset in PYTH_FEEDS)) {
      throw new HttpError(400, 'Unsupported Pyth asset symbol');
    }
    const typedAsset = asset as keyof typeof PYTH_FEEDS;
    res.json({
      asset: typedAsset,
      latest: oracle.getPrice(typedAsset),
      history: oracle.getHistory(typedAsset),
    });
  });

  // Exchange market-data endpoints (strictly separate from Pyth oracle settlement prices)
  router.get('/market-data/:asset/candles', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!exchangeData) {
        throw new HttpError(503, 'Exchange market data service unavailable');
      }
      const asset = String(req.params.asset || '').toUpperCase();
      if (!(asset in PYTH_FEEDS)) {
        throw new HttpError(400, 'Unsupported market-data asset symbol');
      }
      const rawTf = String(req.query.timeframe || '1m').toLowerCase() as Timeframe;
      if (!ALLOWED_TIMEFRAMES.has(rawTf)) {
        throw new HttpError(400, 'Unsupported timeframe');
      }
      const limit = Number(req.query.limit || 300);
      const data = await exchangeData.getCandles(
        asset as keyof typeof PYTH_FEEDS,
        rawTf,
        Number.isFinite(limit) ? limit : 300,
      );
      res.json({
        ...data,
        exchangeWs: exchangeData.getHealth(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/market-data/:asset/ticker', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!exchangeData) {
        throw new HttpError(503, 'Exchange market data service unavailable');
      }
      const asset = String(req.params.asset || '').toUpperCase();
      if (!(asset in PYTH_FEEDS)) {
        throw new HttpError(400, 'Unsupported market-data asset symbol');
      }
      const ticker24h = await exchangeData.getTicker24h(asset as keyof typeof PYTH_FEEDS);
      res.json({
        ticker24h,
        exchangeWs: exchangeData.getHealth(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/market-data/subscribe', (req: Request, res: Response) => {
    if (!exchangeData) {
      throw new HttpError(503, 'Exchange market data service unavailable');
    }
    const body = parseOrThrow(klineSubscribeSchema, req.body);
    exchangeData.ensureKlineStream(body.assetSymbol, body.timeframe);
    res.json({
      subscribed: true,
      assetSymbol: body.assetSymbol,
      timeframe: body.timeframe,
      exchangeWs: exchangeData.getHealth(),
    });
  });

  // Markets endpoints
  router.get('/markets', (req: Request, res: Response) => {
    const markets = engine.listMarkets({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      asset: typeof req.query.asset === 'string' ? req.query.asset : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      duration: typeof req.query.duration === 'string' ? req.query.duration : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
    });
    res.json({
      markets,
      serverTime: Date.now(),
    });
  });

  router.get('/markets/:id', optionalAuth(authService), (req: AuthenticatedRequest, res: Response) => {
    const market = engine.getMarket(String(req.params.id));
    const activity = engine.getMarketActivity(market.id);
    const userPositions = req.session
      ? engine.getPositionsForWallet(req.session.walletAddress).filter((p) => p.marketId === market.id)
      : [];
    const latestPrice =
      market.assetSymbol !== 'EVENT' ? oracle.getPrice(market.assetSymbol) : null;

    res.json({
      market,
      activity,
      userPositions,
      latestPrice,
      serverTime: Date.now(),
    });
  });

  router.post(
    '/markets',
    writeRateLimiter,
    requireAuth(authService),
    (req: AuthenticatedRequest, res: Response) => {
      const body = parseOrThrow(createMarketSchema, req.body);
      const market = engine.createMarket({
        ...body,
        creatorWallet: req.session!.walletAddress,
      });
      res.status(201).json({ market });
    },
  );

  router.post(
    '/markets/:id/participate',
    writeRateLimiter,
    requireAuth(authService),
    (req: AuthenticatedRequest, res: Response) => {
      const body = parseOrThrow(participateSchema, req.body);
      const result = engine.participate({
        marketId: String(req.params.id),
        walletAddress: req.session!.walletAddress,
        side: body.side,
        amount: body.amount,
        idempotencyKey: body.idempotencyKey,
      });
      res.status(result.deduplicated ? 200 : 201).json(result);
    },
  );

  router.post(
    '/markets/:id/resolve',
    writeRateLimiter,
    requireAuth(authService),
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const body = parseOrThrow(resolveMarketSchema, req.body ?? {});
      const market = engine.resolveMarket(String(req.params.id), {
        closePrice: body.overridePrice,
        forcedOutcome: body.outcome,
        reason: body.reason,
      });
      res.json({ market });
    },
  );

  router.post(
    '/markets/:id/cancel',
    writeRateLimiter,
    requireAuth(authService),
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const body = parseOrThrow(resolveMarketSchema, req.body ?? {});
      const market = engine.cancelAndRefund(
        String(req.params.id),
        body.reason || 'Market cancelled by authorized resolver',
      );
      res.json({ market });
    },
  );

  // Portfolio & Profile endpoints
  router.get('/portfolio', requireAuth(authService), (req: AuthenticatedRequest, res: Response) => {
    const walletAddress = req.session!.walletAddress;
    const profile = engine.getOrCreateProfile(walletAddress);
    const positions = engine.getPositionsForWallet(walletAddress);
    res.json({
      profile,
      positions,
      serverTime: Date.now(),
    });
  });

  router.post(
    '/portfolio/faucet',
    writeRateLimiter,
    requireAuth(authService),
    (req: AuthenticatedRequest, res: Response) => {
      const body = parseOrThrow(faucetSchema, req.body ?? {});
      const profile = engine.creditFaucet(req.session!.walletAddress, body.amount);
      res.json({ profile });
    },
  );

  router.patch(
    '/profile/preferences',
    writeRateLimiter,
    requireAuth(authService),
    (req: AuthenticatedRequest, res: Response) => {
      const body = parseOrThrow(preferencesSchema, req.body);
      const profile = engine.updatePreferences(req.session!.walletAddress, body);
      res.json({ profile });
    },
  );

  // Protocol-wide activity feed
  router.get('/activity', (req: Request, res: Response) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 60)));
    const typeFilter = typeof req.query.type === 'string' ? req.query.type : undefined;
    res.json({
      activity: engine.listActivity(limit, typeFilter),
      serverTime: Date.now(),
    });
  });

  return router;
}
