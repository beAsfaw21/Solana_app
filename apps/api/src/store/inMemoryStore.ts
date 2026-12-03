import crypto from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import type {
  ActivityEvent,
  Market,
  Position,
  UserProfile,
} from '../../../../packages/shared/src/index.js';

const PROGRAM_ID = new PublicKey(
  process.env.VITE_PULSE_PROGRAM_ID && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(process.env.VITE_PULSE_PROGRAM_ID)
    ? process.env.VITE_PULSE_PROGRAM_ID
    : '11111111111111111111111111111111',
);

const PDA_MARKER = Buffer.from('ProgramDerivedAddress');

export function deriveMarketPda(numericId: number): string {
  const idBytes = Buffer.alloc(8);
  idBytes.writeBigUInt64LE(BigInt(numericId));
  const seed = Buffer.from('market');
  const programBytes = PROGRAM_ID.toBytes();
  for (let bump = 255; bump >= 0; bump--) {
    const hash = crypto
      .createHash('sha256')
      .update(Buffer.concat([seed, idBytes, Buffer.from([bump]), programBytes, PDA_MARKER]))
      .digest();
    if (!PublicKey.isOnCurve(hash)) {
      return new PublicKey(hash).toBase58();
    }
  }
  throw new Error('Unable to find a viable program address bump seed');
}

export interface MarketStore {
  markets: Map<string, Market>;
  positions: Map<string, Position>;
  idempotencyIndex: Map<string, string>; // `${walletAddress}:${marketId}:${idempotencyKey}` -> positionId
  profiles: Map<string, UserProfile>;
  activities: ActivityEvent[];
  nextNumericMarketId: number;
}

export function createSeededStore(): MarketStore {
  const now = Date.now();
  const markets = new Map<string, Market>();
  const positions = new Map<string, Position>();
  const idempotencyIndex = new Map<string, string>();
  const profiles = new Map<string, UserProfile>();
  const activities: ActivityEvent[] = [];

  const demoTraderA = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
  const demoTraderB = '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1';

  const makeSnapshots = (basePrice: number, startMs: number, count: number, stepSec: number) => {
    const arr: Array<{ time: number; price: number; confidence: number }> = [];
    let p = basePrice;
    for (let i = 0; i < count; i++) {
      const t = Math.floor(startMs / 1000) + i * stepSec;
      p = Number((p * (1 + Math.sin(i * 0.45) * 0.0012)).toFixed(2));
      arr.push({ time: t, price: p, confidence: Number((p * 0.0007).toFixed(4)) });
    }
    return arr;
  };

  const seedMarkets: Market[] = [
    {
      id: 'mkt-sol-5m-live',
      numericId: 101,
      slug: 'sol-usd-5m-round-101',
      question: 'Will SOL/USD finish above $184.50 at round close?',
      description:
        'Short-duration 5-minute SOL/USD price round settled deterministically using Pyth Network Hermes price feed verification.',
      category: 'CRYPTO_PRICE',
      marketType: 'UP_DOWN',
      assetSymbol: 'SOL',
      pythFeedId: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
      durationLabel: '5m',
      durationSeconds: 300,
      openPrice: 184.5,
      openPriceConfidence: 0.11,
      closePrice: null,
      closePriceConfidence: null,
      createdAt: now - 120_000,
      openedAt: now - 120_000,
      closesAt: now + 180_000,
      resolvedAt: null,
      status: 'OPEN',
      outcome: null,
      upPoolTotal: 1450,
      downPoolTotal: 980,
      participantCount: 18,
      protocolFeeBps: 200,
      settled: false,
      resolutionSource: 'Pyth Network (SOL/USD)',
      resolutionMethodology:
        'Resolves UP if Pyth SOL/USD spot price at close timestamp exceeds opening reference price ($184.50) with publish age <= 30s and confidence <= 150 bps; DOWN if below; exact tie triggers full principal refund.',
      onChainMarketPda: deriveMarketPda(101),
      resolutionTxSignature: null,
      priceSnapshots: makeSnapshots(184.5, now - 120_000, 12, 10),
    },
    {
      id: 'mkt-btc-15m-live',
      numericId: 102,
      slug: 'btc-usd-15m-round-102',
      question: 'Will BTC/USD finish above $96,400.00 at 15m close?',
      description:
        '15-minute Bitcoin price round backed by Pyth Hermes institutional price updates and deterministic pool accounting.',
      category: 'CRYPTO_PRICE',
      marketType: 'UP_DOWN',
      assetSymbol: 'BTC',
      pythFeedId: '0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
      durationLabel: '15m',
      durationSeconds: 900,
      openPrice: 96400.0,
      openPriceConfidence: 28.5,
      closePrice: null,
      closePriceConfidence: null,
      createdAt: now - 300_000,
      openedAt: now - 300_000,
      closesAt: now + 600_000,
      resolvedAt: null,
      status: 'OPEN',
      outcome: null,
      upPoolTotal: 4200,
      downPoolTotal: 3900,
      participantCount: 31,
      protocolFeeBps: 200,
      settled: false,
      resolutionSource: 'Pyth Network (BTC/USD)',
      resolutionMethodology:
        'Resolves UP if verified Pyth BTC/USD price at close timestamp is strictly greater than opening reference price ($96,400.00); DOWN if strictly lower.',
      onChainMarketPda: deriveMarketPda(102),
      resolutionTxSignature: null,
      priceSnapshots: makeSnapshots(96400, now - 300_000, 18, 15),
    },
    {
      id: 'mkt-eth-1h-live',
      numericId: 103,
      slug: 'eth-usd-1h-round-103',
      question: 'Will ETH/USD hold above $3,420.00 over the 1-hour window?',
      description:
        'Hourly Ethereum momentum round with transparent pari-mutuel pool distribution and automated oracle lock.',
      category: 'CRYPTO_PRICE',
      marketType: 'UP_DOWN',
      assetSymbol: 'ETH',
      pythFeedId: '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace',
      durationLabel: '1h',
      durationSeconds: 3600,
      openPrice: 3420.0,
      openPriceConfidence: 1.4,
      closePrice: null,
      closePriceConfidence: null,
      createdAt: now - 900_000,
      openedAt: now - 900_000,
      closesAt: now + 2700_000,
      resolvedAt: null,
      status: 'OPEN',
      outcome: null,
      upPoolTotal: 2100,
      downPoolTotal: 2650,
      participantCount: 24,
      protocolFeeBps: 200,
      settled: false,
      resolutionSource: 'Pyth Network (ETH/USD)',
      resolutionMethodology:
        'Resolves UP if verified Pyth ETH/USD price at close exceeds $3,420.00; DOWN if below.',
      onChainMarketPda: deriveMarketPda(103),
      resolutionTxSignature: null,
      priceSnapshots: makeSnapshots(3420, now - 900_000, 24, 30),
    },
    {
      id: 'mkt-jup-24h-live',
      numericId: 104,
      slug: 'jup-usd-24h-round-104',
      question: 'Will JUP/USD close higher than $1.1800 in 24 hours?',
      description:
        'Long-duration 24-hour Solana ecosystem asset market tracking Jupiter (JUP/USD) spot pricing via Pyth.',
      category: 'CRYPTO_PRICE',
      marketType: 'UP_DOWN',
      assetSymbol: 'JUP',
      pythFeedId: '0x0a0408d619e9380abad35060f9192039ed5042fa6f82301d0e48bb52be830996',
      durationLabel: '24h',
      durationSeconds: 86400,
      openPrice: 1.18,
      openPriceConfidence: 0.0009,
      closePrice: null,
      closePriceConfidence: null,
      createdAt: now - 7200_000,
      openedAt: now - 7200_000,
      closesAt: now + 79200_000,
      resolvedAt: null,
      status: 'OPEN',
      outcome: null,
      upPoolTotal: 1890,
      downPoolTotal: 1120,
      participantCount: 15,
      protocolFeeBps: 200,
      settled: false,
      resolutionSource: 'Pyth Network (JUP/USD)',
      resolutionMethodology:
        'Resolves UP if Pyth JUP/USD price at 24h close exceeds opening reference $1.1800; DOWN if lower.',
      onChainMarketPda: deriveMarketPda(104),
      resolutionTxSignature: null,
      priceSnapshots: makeSnapshots(1.18, now - 7200_000, 30, 120),
    },
    {
      id: 'mkt-event-solana-tps',
      numericId: 105,
      slug: 'solana-firedancer-devnet-milestone',
      question: 'Will Solana Mainnet sustain > 4,500 non-vote TPS this week?',
      description:
        'Event-based binary prediction market evaluating weekly sustained non-vote throughput across Solana validator telemetry.',
      category: 'EVENT_BINARY',
      marketType: 'BINARY_EVENT',
      assetSymbol: 'EVENT',
      pythFeedId: null,
      durationLabel: '7d',
      durationSeconds: 604800,
      openPrice: 4500,
      openPriceConfidence: null,
      closePrice: null,
      closePriceConfidence: null,
      createdAt: now - 86_400_000,
      openedAt: now - 86_400_000,
      closesAt: now + 518_400_000,
      resolvedAt: null,
      status: 'OPEN',
      outcome: null,
      upPoolTotal: 6400,
      downPoolTotal: 5100,
      participantCount: 44,
      protocolFeeBps: 200,
      settled: false,
      resolutionSource: 'Solana Beach & Jito Telemetry Consensus',
      resolutionMethodology:
        'Resolves UP (Yes) if official 1-hour rolling average non-vote TPS exceeds 4,500 on at least two independent Solana analytics indexers before close; otherwise DOWN (No).',
      onChainMarketPda: deriveMarketPda(105),
      resolutionTxSignature: null,
      priceSnapshots: [],
    },
    {
      id: 'mkt-macro-fed-rate',
      numericId: 106,
      slug: 'fomc-rate-hold-binary',
      question: 'Will the Federal Reserve hold target policy rates unchanged at the next FOMC decision?',
      description:
        'Macro binary market tracking FOMC target rate statement with unambiguous Federal Reserve release settlement.',
      category: 'MACRO',
      marketType: 'BINARY_EVENT',
      assetSymbol: 'EVENT',
      pythFeedId: null,
      durationLabel: 'Event',
      durationSeconds: 432000,
      openPrice: 1,
      openPriceConfidence: null,
      closePrice: null,
      closePriceConfidence: null,
      createdAt: now - 43_200_000,
      openedAt: now - 43_200_000,
      closesAt: now + 388_800_000,
      resolvedAt: null,
      status: 'OPEN',
      outcome: null,
      upPoolTotal: 8900,
      downPoolTotal: 3200,
      participantCount: 52,
      protocolFeeBps: 200,
      settled: false,
      resolutionSource: 'Federal Reserve Official FOMC Press Release',
      resolutionMethodology:
        'Resolves UP (Yes) if the Federal Reserve official statement leaves the federal funds target range unchanged; DOWN (No) upon any cut or hike.',
      onChainMarketPda: deriveMarketPda(106),
      resolutionTxSignature: null,
      priceSnapshots: [],
    },
    {
      id: 'mkt-sol-5m-resolved-98',
      numericId: 98,
      slug: 'sol-usd-5m-round-98',
      question: 'SOL/USD 5m Round #98 — Reference $182.90',
      description: 'Completed 5-minute SOL/USD prediction round with deterministic Pyth settlement.',
      category: 'CRYPTO_PRICE',
      marketType: 'UP_DOWN',
      assetSymbol: 'SOL',
      pythFeedId: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
      durationLabel: '5m',
      durationSeconds: 300,
      openPrice: 182.9,
      openPriceConfidence: 0.09,
      closePrice: 183.85,
      closePriceConfidence: 0.1,
      createdAt: now - 1_500_000,
      openedAt: now - 1_500_000,
      closesAt: now - 1_200_000,
      resolvedAt: now - 1_197_000,
      status: 'RESOLVED',
      outcome: 'UP',
      upPoolTotal: 1800,
      downPoolTotal: 1200,
      participantCount: 22,
      protocolFeeBps: 200,
      settled: true,
      resolutionSource: 'Pyth Network (SOL/USD)',
      resolutionMethodology:
        'Settled UP: close price $183.85 > reference price $182.90 within 30s freshness window.',
      onChainMarketPda: deriveMarketPda(98),
      resolutionTxSignature: '4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZAMdL4VZHirAnR9sW3vK6Q7x9m2z8r',
      priceSnapshots: makeSnapshots(182.9, now - 1_500_000, 15, 20),
    },
    {
      id: 'mkt-btc-15m-resolved-97',
      numericId: 97,
      slug: 'btc-usd-15m-round-97',
      question: 'BTC/USD 15m Round #97 — Reference $96,820.00',
      description: 'Completed 15-minute BTC/USD prediction round resolved via Pyth Network.',
      category: 'CRYPTO_PRICE',
      marketType: 'UP_DOWN',
      assetSymbol: 'BTC',
      pythFeedId: '0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
      durationLabel: '15m',
      durationSeconds: 900,
      openPrice: 96820.0,
      openPriceConfidence: 24.0,
      closePrice: 96510.0,
      closePriceConfidence: 22.0,
      createdAt: now - 3_000_000,
      openedAt: now - 3_000_000,
      closesAt: now - 2_100_000,
      resolvedAt: now - 2_096_000,
      status: 'RESOLVED',
      outcome: 'DOWN',
      upPoolTotal: 3100,
      downPoolTotal: 2700,
      participantCount: 29,
      protocolFeeBps: 200,
      settled: true,
      resolutionSource: 'Pyth Network (BTC/USD)',
      resolutionMethodology:
        'Settled DOWN: close price $96,510.00 < reference price $96,820.00.',
      onChainMarketPda: deriveMarketPda(97),
      resolutionTxSignature: '2nP7K9Lm8Qr4TvWx6Yz3Ac5Bd7Ef9Gh1Jk3Mn5Pq7Rs9Tu1Vw3Xy5Za7Bc9D',
      priceSnapshots: makeSnapshots(96820, now - 3_000_000, 20, 45),
    },
    {
      id: 'mkt-eth-1h-refunded-96',
      numericId: 96,
      slug: 'eth-usd-1h-round-96',
      question: 'ETH/USD 1h Round #96 — Oracle Maintenance Refund',
      description: 'Historical round demonstrating deterministic safety refund when oracle maintenance interrupted settlement.',
      category: 'CRYPTO_PRICE',
      marketType: 'UP_DOWN',
      assetSymbol: 'ETH',
      pythFeedId: '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace',
      durationLabel: '1h',
      durationSeconds: 3600,
      openPrice: 3405.0,
      openPriceConfidence: 1.1,
      closePrice: null,
      closePriceConfidence: null,
      createdAt: now - 7_200_000,
      openedAt: now - 7_200_000,
      closesAt: now - 3_600_000,
      resolvedAt: now - 3_550_000,
      status: 'REFUNDED',
      outcome: 'CANCELLED',
      upPoolTotal: 900,
      downPoolTotal: 850,
      participantCount: 11,
      protocolFeeBps: 200,
      settled: true,
      resolutionSource: 'Pyth Network (ETH/USD)',
      resolutionMethodology:
        'Oracle feed exceeded confidence interval guard at settlement window; protocol refunded 100% of participant principal.',
      onChainMarketPda: deriveMarketPda(96),
      resolutionTxSignature: '5kL2M8Np4Qr6St8Uv0Wx2Yz4Ab6Cd8Ef0Gh2Ij4Kl6Mn8Op0Qr2St4Uv6Wx8Y',
      priceSnapshots: makeSnapshots(3405, now - 7_200_000, 20, 60),
    },
  ];

  for (const m of seedMarkets) {
    markets.set(m.id, m);
  }

  // Seed historical activities
  activities.push(
    {
      id: 'act-seed-1',
      type: 'MARKET_RESOLVED',
      marketId: 'mkt-sol-5m-resolved-98',
      marketQuestion: seedMarkets[6].question,
      assetSymbol: 'SOL',
      walletAddress: null,
      side: null,
      amount: 3000,
      outcome: 'UP',
      txSignature: seedMarkets[6].resolutionTxSignature,
      note: 'Pyth SOL/USD settled at $183.85 vs $182.90 reference',
      timestamp: now - 1_197_000,
    },
    {
      id: 'act-seed-2',
      type: 'POSITION_PLACED',
      marketId: 'mkt-sol-5m-live',
      marketQuestion: seedMarkets[0].question,
      assetSymbol: 'SOL',
      walletAddress: demoTraderA,
      side: 'UP',
      amount: 350,
      outcome: null,
      txSignature: null,
      note: 'Simulated credit participation in UP pool',
      timestamp: now - 85_000,
    },
    {
      id: 'act-seed-3',
      type: 'POSITION_PLACED',
      marketId: 'mkt-btc-15m-live',
      marketQuestion: seedMarkets[1].question,
      assetSymbol: 'BTC',
      walletAddress: demoTraderB,
      side: 'DOWN',
      amount: 600,
      outcome: null,
      txSignature: null,
      note: 'Simulated credit participation in DOWN pool',
      timestamp: now - 45_000,
    },
    {
      id: 'act-seed-4',
      type: 'REFUND_ISSUED',
      marketId: 'mkt-eth-1h-refunded-96',
      marketQuestion: seedMarkets[8].question,
      assetSymbol: 'ETH',
      walletAddress: null,
      side: null,
      amount: 1750,
      outcome: 'CANCELLED',
      txSignature: seedMarkets[8].resolutionTxSignature,
      note: '100% principal returned due to oracle confidence guard',
      timestamp: now - 3_550_000,
    },
  );

  return {
    markets,
    positions,
    idempotencyIndex,
    profiles,
    activities,
    nextNumericMarketId: 107,
  };
}
