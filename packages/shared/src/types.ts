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
