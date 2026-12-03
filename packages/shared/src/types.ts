export type MarketStatus =
  | 'CREATED'
  | 'OPEN'
  | 'LOCKED'
  | 'RESOLVING'
  | 'RESOLVED'
  | 'CANCELLED'
  | 'DISPUTED'
  | 'REFUNDED';

export type MarketCategory = 'CRYPTO_PRICE' | 'EVENT_BINARY' | 'MACRO';

export type MarketType = 'UP_DOWN' | 'BINARY_EVENT' | 'MULTI_OUTCOME';

export type AssetSymbol = 'SOL' | 'BTC' | 'ETH' | 'JUP' | 'EVENT';

export type PredictionSide = 'UP' | 'DOWN';

export type ResolutionOutcome = 'UP' | 'DOWN' | 'TIE_REFUND' | 'CANCELLED';

export type PositionStatus = 'ACTIVE' | 'WON' | 'LOST' | 'REFUNDED';

export type ActivityEventType =
  | 'MARKET_CREATED'
  | 'POSITION_PLACED'
  | 'MARKET_OPENED'
  | 'MARKET_LOCKED'
  | 'MARKET_RESOLVING'
  | 'MARKET_RESOLVED'
  | 'MARKET_DISPUTED'
  | 'MARKET_CANCELLED'
  | 'REFUND_ISSUED';

export interface PricePoint {
  assetSymbol: Exclude<AssetSymbol, 'EVENT'>;
  price: number;
  confidence: number;
  publishTime: number; // Unix seconds
  receivedAt: number; // Unix ms
  source: 'PYTH_HERMES' | 'SEEDED_BASELINE';
  isStale: boolean;
  changePct?: number;
}

export type DataOrigin = 'SEEDED_DEMO' | 'LIVE_PROTOCOL';

export interface OracleHealth {
  status: 'LIVE' | 'STALE' | 'UNAVAILABLE';
  lastSuccessAt: number | null;
  lastAttemptAt: number | null;
  lastError: string | null;
}

export interface Market {
  id: string;
  numericId: number;
  slug: string;
  question: string;
  description: string;
  category: MarketCategory;
  marketType: MarketType;
  assetSymbol: AssetSymbol;
  pythFeedId: string | null;
  durationLabel: string;
  durationSeconds: number;
  openPrice: number | null;
  openPriceConfidence: number | null;
  closePrice: number | null;
  closePriceConfidence: number | null;
  createdAt: number; // Unix ms
  openedAt: number; // Unix ms
  closesAt: number; // Unix ms
  resolvedAt: number | null;
  status: MarketStatus;
  outcome: ResolutionOutcome | null;
  upPoolTotal: number;
  downPoolTotal: number;
  participantCount: number;
  protocolFeeBps: number;
  settled: boolean;
  dataOrigin: DataOrigin;
  oracleVerified: boolean;
  resolutionSource: string;
  resolutionMethodology: string;
  onChainMarketPda: string;
  resolutionTxSignature: string | null;
  priceSnapshots: Array<{
    time: number; // Unix seconds
    price: number;
    confidence: number;
  }>;
}

export interface Position {
  id: string;
  marketId: string;
  marketQuestion: string;
  assetSymbol: AssetSymbol;
  walletAddress: string;
  side: PredictionSide;
  amount: number;
  idempotencyKey: string;
  placedAt: number; // Unix ms
  status: PositionStatus;
  payoutAmount: number;
  realizedPnl: number;
  settledAt: number | null;
}

export interface UserPreferences {
  defaultStake: number;
  staleAlerts: boolean;
  currency: 'USDC_SIM' | 'USD';
  compactMode: boolean;
}

export interface UserProfile {
  walletAddress: string;
  simulatedBalance: number;
  totalDepositedCredits: number;
  totalWagered: number;
  totalPayouts: number;
  winCount: number;
  lossCount: number;
  refundCount: number;
  preferences: UserPreferences;
  createdAt: number;
  lastActiveAt: number;
}

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  marketId: string;
  marketQuestion: string;
  assetSymbol: AssetSymbol;
  walletAddress: string | null;
  side: PredictionSide | null;
  amount: number | null;
  outcome: ResolutionOutcome | null;
  txSignature: string | null;
  note: string;
  dataOrigin: DataOrigin;
  timestamp: number; // Unix ms
}

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';

export type ChartType = 'candlestick' | 'line' | 'area';

export type ExchangeDataSource = 'BINANCE_SPOT' | 'COINBASE_SPOT' | 'DEMO_FALLBACK';

export interface OHLCVCandle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ExchangeTicker24h {
  assetSymbol: Exclude<AssetSymbol, 'EVENT'>;
  pair: string;
  lastPrice: number;
  priceChange24h: number;
  priceChangePercent24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  quoteVolume24h: number;
  updatedAt: number; // Unix ms
  source: ExchangeDataSource;
  isLive: boolean;
}

export interface ExchangeWSHealth {
  connected: boolean;
  provider: 'BINANCE_WS' | 'NONE';
  lastTickAt: number | null;
  lastError: string | null;
}

export interface PlatformStats {
  totalVolume: number;
  activeMarketsCount: number;
  resolvedMarketsCount: number;
  totalParticipants: number;
  serverTime: number;
  oracleHealth: OracleHealth;
}

export type WSServerEvent =
  | {
      type: 'sync:init';
      payload: {
        serverTime: number;
        prices: Record<string, PricePoint>;
        stats: PlatformStats;
        exchangeHealth?: ExchangeWSHealth;
      };
    }
  | {
      type: 'prices:tick';
      payload: {
        serverTime: number;
        prices: Record<string, PricePoint>;
      };
    }
  | {
      type: 'exchange:kline';
      payload: {
        assetSymbol: Exclude<AssetSymbol, 'EVENT'>;
        timeframe: Timeframe;
        candle: OHLCVCandle;
        ticker24h: ExchangeTicker24h | null;
        source: ExchangeDataSource;
        serverTime: number;
      };
    }
  | {
      type: 'exchange:status';
      payload: ExchangeWSHealth;
    }
  | {
      type: 'market:created';
      payload: Market;
    }
  | {
      type: 'market:updated';
      payload: Market;
    }
  | {
      type: 'market:resolved';
      payload: Market;
    }
  | {
      type: 'activity:new';
      payload: ActivityEvent;
    }
  | {
      type: 'portfolio:updated';
      payload: {
        walletAddress: string;
        profile: UserProfile;
        positions: Position[];
      };
    };
