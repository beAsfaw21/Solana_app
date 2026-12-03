import type {
  ActivityEvent,
  AssetSymbol,
  ExchangeDataSource,
  ExchangeTicker24h,
  ExchangeWSHealth,
  Market,
  OHLCVCandle,
  OracleHealth,
  PlatformStats,
  Position,
  PredictionSide,
  PricePoint,
  Timeframe,
  UserPreferences,
  UserProfile,
} from '@pulse/shared';

// Security: Keep Bearer token exclusively in JS memory (never localStorage/sessionStorage)
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type') && init?.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const pulseApi = {
  getStats: () =>
    request<{
      stats: PlatformStats;
      prices: Record<string, PricePoint>;
      exchangeWs?: ExchangeWSHealth | null;
    }>('/api/stats'),

  retryOracle: () =>
    request<{ oracleHealth: OracleHealth; prices: Record<string, PricePoint> }>('/api/oracle/retry', {
      method: 'POST',
    }),

  getMarkets: (params?: Record<string, string>) => {
    const qs = params ? new URLSearchParams(params).toString() : '';
    return request<{ markets: Market[]; serverTime: number }>(
      `/api/markets${qs ? `?${qs}` : ''}`,
    );
  },

  getMarketDetail: (id: string) =>
    request<{
      market: Market;
      activity: ActivityEvent[];
      userPositions: Position[];
      latestPrice: PricePoint | null;
      serverTime: number;
    }>(`/api/markets/${encodeURIComponent(id)}`),

  getPriceHistory: (asset: Exclude<AssetSymbol, 'EVENT'>) =>
    request<{
      asset: Exclude<AssetSymbol, 'EVENT'>;
      latest: PricePoint;
      history: Array<{ time: number; price: number; confidence: number }>;
    }>(`/api/prices/${encodeURIComponent(asset)}/history`),

  getMarketDataCandles: (
    asset: Exclude<AssetSymbol, 'EVENT'>,
    timeframe: Timeframe,
    limit = 300,
  ) =>
    request<{
      asset: Exclude<AssetSymbol, 'EVENT'>;
      pair: string;
      timeframe: Timeframe;
      candles: OHLCVCandle[];
      ticker24h: ExchangeTicker24h;
      source: ExchangeDataSource;
      isLive: boolean;
      fetchedAt: number;
      exchangeWs: ExchangeWSHealth;
    }>(
      `/api/market-data/${encodeURIComponent(asset)}/candles?timeframe=${encodeURIComponent(timeframe)}&limit=${limit}`,
    ),

  getMarketDataTicker: (asset: Exclude<AssetSymbol, 'EVENT'>) =>
    request<{
      ticker24h: ExchangeTicker24h;
      exchangeWs: ExchangeWSHealth;
    }>(`/api/market-data/${encodeURIComponent(asset)}/ticker`),

  subscribeKlineStream: (
    assetSymbol: Exclude<AssetSymbol, 'EVENT'>,
    timeframe: Timeframe,
  ) =>
    request<{
      subscribed: boolean;
      assetSymbol: Exclude<AssetSymbol, 'EVENT'>;
      timeframe: Timeframe;
      exchangeWs: ExchangeWSHealth;
    }>('/api/market-data/subscribe', {
      method: 'POST',
      body: JSON.stringify({ assetSymbol, timeframe }),
    }),

  createMarket: (payload: {
    question: string;
    description: string;
    category: 'CRYPTO_PRICE' | 'EVENT_BINARY' | 'MACRO';
    marketType: 'UP_DOWN' | 'BINARY_EVENT';
    assetSymbol: AssetSymbol;
    durationSeconds: number;
    resolutionMethodology: string;
  }) =>
    request<{ market: Market }>('/api/markets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  participate: (
    marketId: string,
    payload: { side: PredictionSide; amount: number; idempotencyKey: string },
  ) =>
    request<{
      position: Position;
      market: Market;
      profile: UserProfile;
      deduplicated: boolean;
    }>(`/api/markets/${encodeURIComponent(marketId)}/participate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  issueNonce: (walletAddress: string) =>
    request<{ nonce: string; message: string; expiresAt: number }>('/api/auth/nonce', {
      method: 'POST',
      body: JSON.stringify({ walletAddress }),
    }),

  verifySignature: (payload: {
    walletAddress: string;
    nonce: string;
    signature: string;
  }) =>
    request<{
      token: string;
      session: { walletAddress: string; role: 'USER' | 'ADMIN'; exp: number };
      profile: UserProfile;
    }>('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getPortfolio: () =>
    request<{ profile: UserProfile; positions: Position[]; serverTime: number }>('/api/portfolio'),

  requestFaucet: (amount = 1000) =>
    request<{ profile: UserProfile }>('/api/portfolio/faucet', {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),

  updatePreferences: (patch: Partial<UserPreferences>) =>
    request<{ profile: UserProfile }>('/api/profile/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  getActivity: (limit = 80, type?: string) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (type && type !== 'ALL') params.set('type', type);
    return request<{ activity: ActivityEvent[]; serverTime: number }>(
      `/api/activity?${params.toString()}`,
    );
  },
};
