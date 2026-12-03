import { WebSocket } from 'ws';
import type {
  AssetSymbol,
  ExchangeDataSource,
  ExchangeTicker24h,
  ExchangeWSHealth,
  OHLCVCandle,
  Timeframe,
} from '../../../../packages/shared/src/index.js';

export type CryptoSymbol = Exclude<AssetSymbol, 'EVENT'>;

interface PairConfig {
  binanceSymbol: string;
  coinbaseProduct: string | null;
  displayPair: string;
  decimals: number;
  fallbackBase: number;
}

const PAIR_CONFIG: Record<CryptoSymbol, PairConfig> = {
  SOL: {
    binanceSymbol: 'SOLUSDT',
    coinbaseProduct: 'SOL-USD',
    displayPair: 'SOL/USDT',
    decimals: 2,
    fallbackBase: 67.4,
  },
  BTC: {
    binanceSymbol: 'BTCUSDT',
    coinbaseProduct: 'BTC-USD',
    displayPair: 'BTC/USDT',
    decimals: 2,
    fallbackBase: 59750,
  },
  ETH: {
    binanceSymbol: 'ETHUSDT',
    coinbaseProduct: 'ETH-USD',
    displayPair: 'ETH/USDT',
    decimals: 2,
    fallbackBase: 1650,
  },
  JUP: {
    binanceSymbol: 'JUPUSDT',
    coinbaseProduct: null,
    displayPair: 'JUP/USDT',
    decimals: 4,
    fallbackBase: 0.222,
  },
};

const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
};

const COINBASE_GRANULARITY: Partial<Record<Timeframe, number>> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '1d': 86400,
};

interface CachedCandles {
  candles: OHLCVCandle[];
  source: ExchangeDataSource;
  fetchedAt: number;
}

export interface KlineBroadcastEvent {
  assetSymbol: CryptoSymbol;
  timeframe: Timeframe;
  candle: OHLCVCandle;
  ticker24h: ExchangeTicker24h | null;
  source: ExchangeDataSource;
}

export class ExchangeMarketDataService {
  private readonly binanceRestUrl = 'https://api.binance.com';
  private readonly binanceWsUrl = 'wss://stream.binance.com:9443/stream';
  private readonly candleCache = new Map<string, CachedCandles>();
  private readonly tickerCache = new Map<CryptoSymbol, ExchangeTicker24h>();
  private readonly activeStreams = new Set<string>();

  private ws: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private started = false;
  private closedManually = false;
  private wsConnected = false;
  private lastTickAt: number | null = null;
  private lastError: string | null = null;

  private readonly klineListeners = new Set<(event: KlineBroadcastEvent) => void>();
  private readonly statusListeners = new Set<(status: ExchangeWSHealth) => void>();

  constructor() {
    for (const sym of Object.keys(PAIR_CONFIG) as CryptoSymbol[]) {
      const bin = PAIR_CONFIG[sym].binanceSymbol.toLowerCase();
      this.activeStreams.add(`${bin}@kline_1m`);
      this.activeStreams.add(`${bin}@ticker`);
    }
  }

  public start(): void {
    if (this.started) return;
    this.started = true;
    this.closedManually = false;
    void this.prefetchAllTickers();
    this.connectBinanceWs();
  }

  public stop(): void {
    this.closedManually = true;
    this.started = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }
    this.wsConnected = false;
  }

  public onKline(listener: (event: KlineBroadcastEvent) => void): () => void {
    this.klineListeners.add(listener);
    return () => {
      this.klineListeners.delete(listener);
    };
  }

  public onStatus(listener: (status: ExchangeWSHealth) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public getHealth(): ExchangeWSHealth {
    return {
      connected: this.wsConnected,
      provider: this.wsConnected ? 'BINANCE_WS' : 'NONE',
      lastTickAt: this.lastTickAt,
      lastError: this.lastError,
    };
  }

  public ensureKlineStream(asset: CryptoSymbol, timeframe: Timeframe): void {
    const cfg = PAIR_CONFIG[asset];
    if (!cfg) return;
    const stream = `${cfg.binanceSymbol.toLowerCase()}@kline_${timeframe}`;
    if (this.activeStreams.has(stream)) return;
    this.activeStreams.add(stream);

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          method: 'SUBSCRIBE',
          params: [stream],
          id: Date.now(),
        }),
      );
    }
  }

  private async prefetchAllTickers(): Promise<void> {
    await Promise.allSettled(
      (Object.keys(PAIR_CONFIG) as CryptoSymbol[]).map((sym) => this.getTicker24h(sym)),
    );
  }

  private connectBinanceWs(): void {
    if (this.closedManually) return;
    const streamQuery = Array.from(this.activeStreams).slice(0, 24).join('/');
    const url = `${this.binanceWsUrl}?streams=${streamQuery}`;

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.on('open', () => {
        this.wsConnected = true;
        this.reconnectAttempt = 0;
        this.lastError = null;
        this.emitStatus();
      });

      socket.on('message', (raw) => {
        try {
          const parsed = JSON.parse(raw.toString()) as {
            stream?: string;
            data?: Record<string, unknown>;
          };
          const payload = parsed.data ?? (parsed as unknown as Record<string, unknown>);
          const eventType = payload?.e;

          if (eventType === 'kline') {
            this.handleKlineMessage(payload);
          } else if (eventType === '24hrTicker') {
            this.handleTickerMessage(payload);
          }
        } catch {
          // Ignore malformed WS payloads
        }
      });

      socket.on('close', () => {
        this.wsConnected = false;
        this.ws = null;
        this.emitStatus();
        if (!this.closedManually) {
          this.scheduleReconnect();
        }
      });

      socket.on('error', (err) => {
        this.lastError = err.message || 'Binance WebSocket error';
        this.wsConnected = false;
        this.emitStatus();
        socket.close();
      });
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Unable to open exchange WebSocket';
      this.wsConnected = false;
      this.emitStatus();
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually || this.reconnectTimer) return;
    const delayMs = Math.min(15_000, 1000 * 2 ** this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectBinanceWs();
    }, delayMs);
  }

  private handleKlineMessage(payload: Record<string, unknown>): void {
    const binSym = String(payload.s || '').toUpperCase();
    const asset = (Object.keys(PAIR_CONFIG) as CryptoSymbol[]).find(
      (k) => PAIR_CONFIG[k].binanceSymbol === binSym,
    );
    if (!asset) return;

    const k = payload.k as Record<string, unknown> | undefined;
    if (!k) return;

    const tf = String(k.i || '') as Timeframe;
    if (!(tf in TIMEFRAME_SECONDS)) return;

    const candle: OHLCVCandle = {
      time: Math.floor(Number(k.t) / 1000),
      open: Number(k.o),
      high: Number(k.h),
      low: Number(k.l),
      close: Number(k.c),
      volume: Number(k.v),
    };
    if (!Number.isFinite(candle.close) || !Number.isFinite(candle.time)) return;

    this.lastTickAt = Date.now();

    // Update cached candle array incrementally
    for (const [cacheKey, entry] of this.candleCache.entries()) {
      if (cacheKey.startsWith(`${asset}:${tf}:`)) {
        const arr = entry.candles;
        const last = arr[arr.length - 1];
        if (!last || candle.time > last.time) {
          arr.push(candle);
          if (arr.length > 500) arr.shift();
        } else if (candle.time === last.time) {
          arr[arr.length - 1] = candle;
        }
        entry.fetchedAt = Date.now();
      }
    }

    const ticker = this.tickerCache.get(asset) ?? null;
    if (ticker) {
      ticker.lastPrice = candle.close;
      ticker.updatedAt = Date.now();
      if (candle.high > ticker.high24h) ticker.high24h = candle.high;
      if (candle.low < ticker.low24h) ticker.low24h = candle.low;
    }

    const event: KlineBroadcastEvent = {
      assetSymbol: asset,
      timeframe: tf,
      candle,
      ticker24h: ticker ? { ...ticker } : null,
      source: 'BINANCE_SPOT',
    };
    for (const listener of this.klineListeners) {
      listener(event);
    }
  }

  private handleTickerMessage(payload: Record<string, unknown>): void {
    const binSym = String(payload.s || '').toUpperCase();
    const asset = (Object.keys(PAIR_CONFIG) as CryptoSymbol[]).find(
      (k) => PAIR_CONFIG[k].binanceSymbol === binSym,
    );
    if (!asset) return;

    const cfg = PAIR_CONFIG[asset];
    const ticker: ExchangeTicker24h = {
      assetSymbol: asset,
      pair: cfg.displayPair,
      lastPrice: Number(payload.c),
      priceChange24h: Number(payload.p),
      priceChangePercent24h: Number(payload.P),
      high24h: Number(payload.h),
      low24h: Number(payload.l),
      volume24h: Number(payload.v),
      quoteVolume24h: Number(payload.q),
      updatedAt: Date.now(),
      source: 'BINANCE_SPOT',
      isLive: true,
    };
    if (Number.isFinite(ticker.lastPrice)) {
      this.tickerCache.set(asset, ticker);
      this.lastTickAt = Date.now();
    }
  }

  private emitStatus(): void {
    const health = this.getHealth();
    for (const listener of this.statusListeners) {
      listener(health);
    }
  }

  public async getTicker24h(asset: CryptoSymbol): Promise<ExchangeTicker24h> {
    const existing = this.tickerCache.get(asset);
    if (existing && Date.now() - existing.updatedAt < 4000) {
      return existing;
    }

    const cfg = PAIR_CONFIG[asset];
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(
        `${this.binanceRestUrl}/api/v3/ticker/24hr?symbol=${cfg.binanceSymbol}`,
        { signal: controller.signal },
      );
      clearTimeout(timer);
      if (!res.ok) throw new Error(`Binance ticker HTTP ${res.status}`);
      const d = (await res.json()) as Record<string, string>;
      const ticker: ExchangeTicker24h = {
        assetSymbol: asset,
        pair: cfg.displayPair,
        lastPrice: Number(d.lastPrice),
        priceChange24h: Number(d.priceChange),
        priceChangePercent24h: Number(d.priceChangePercent),
        high24h: Number(d.highPrice),
        low24h: Number(d.lowPrice),
        volume24h: Number(d.volume),
        quoteVolume24h: Number(d.quoteVolume),
        updatedAt: Date.now(),
        source: 'BINANCE_SPOT',
        isLive: true,
      };
      this.tickerCache.set(asset, ticker);
      return ticker;
    } catch {
      if (existing) {
        return { ...existing, isLive: false };
      }
      return {
        assetSymbol: asset,
        pair: cfg.displayPair,
        lastPrice: cfg.fallbackBase,
        priceChange24h: 0,
        priceChangePercent24h: 0,
        high24h: cfg.fallbackBase,
        low24h: cfg.fallbackBase,
        volume24h: 0,
        quoteVolume24h: 0,
        updatedAt: Date.now(),
        source: 'DEMO_FALLBACK',
        isLive: false,
      };
    }
  }

  public async getCandles(
    asset: CryptoSymbol,
    timeframe: Timeframe,
    limit = 300,
  ): Promise<{
    asset: CryptoSymbol;
    pair: string;
    timeframe: Timeframe;
    candles: OHLCVCandle[];
    ticker24h: ExchangeTicker24h;
    source: ExchangeDataSource;
    isLive: boolean;
    fetchedAt: number;
  }> {
    this.ensureKlineStream(asset, timeframe);
    const cfg = PAIR_CONFIG[asset];
    const safeLimit = Math.max(30, Math.min(500, limit));
    const cacheKey = `${asset}:${timeframe}:${safeLimit}`;
    const cached = this.candleCache.get(cacheKey);
    const ttlMs = timeframe === '1m' ? 4000 : 12000;

    if (cached && Date.now() - cached.fetchedAt < ttlMs) {
      const ticker24h = await this.getTicker24h(asset);
      return {
        asset,
        pair: cfg.displayPair,
        timeframe,
        candles: cached.candles,
        ticker24h,
        source: cached.source,
        isLive: cached.source !== 'DEMO_FALLBACK',
        fetchedAt: cached.fetchedAt,
      };
    }

    // 1. Primary: Binance Spot Klines REST
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const url = `${this.binanceRestUrl}/api/v3/klines?symbol=${cfg.binanceSymbol}&interval=${timeframe}&limit=${safeLimit}`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`Binance klines HTTP ${res.status}`);

      const rows = (await res.json()) as Array<Array<string | number>>;
      const candles: OHLCVCandle[] = rows.map((row) => ({
        time: Math.floor(Number(row[0]) / 1000),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volume: Number(row[5]),
      }));

      const fetchedAt = Date.now();
      this.candleCache.set(cacheKey, {
        candles,
        source: 'BINANCE_SPOT',
        fetchedAt,
      });
      const ticker24h = await this.getTicker24h(asset);
      return {
        asset,
        pair: cfg.displayPair,
        timeframe,
        candles,
        ticker24h,
        source: 'BINANCE_SPOT',
        isLive: true,
        fetchedAt,
      };
    } catch {
      // 2. Fallback: Coinbase Exchange public candles
      const cbGran = COINBASE_GRANULARITY[timeframe];
      if (cfg.coinbaseProduct && cbGran) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const url = `https://api.exchange.coinbase.com/products/${cfg.coinbaseProduct}/candles?granularity=${cbGran}`;
          const res = await fetch(url, { signal: controller.signal });
          clearTimeout(timer);
          if (!res.ok) throw new Error(`Coinbase candles HTTP ${res.status}`);
          const rows = (await res.json()) as Array<[number, number, number, number, number, number]>;
          const candles: OHLCVCandle[] = rows
            .slice(0, safeLimit)
            .map(([time, low, high, open, close, volume]) => ({
              time,
              open,
              high,
              low,
              close,
              volume,
            }))
            .sort((a, b) => a.time - b.time);

          const fetchedAt = Date.now();
          this.candleCache.set(cacheKey, {
            candles,
            source: 'COINBASE_SPOT',
            fetchedAt,
          });
          const ticker24h = await this.getTicker24h(asset);
          return {
            asset,
            pair: cfg.displayPair,
            timeframe,
            candles,
            ticker24h,
            source: 'COINBASE_SPOT',
            isLive: true,
            fetchedAt,
          };
        } catch {
          // Proceed to explicit labeled fallback
        }
      }
    }

    // 3. Explicit Demo Fallback ONLY when all real exchange APIs are unreachable
    const step = TIMEFRAME_SECONDS[timeframe];
    const nowSec = Math.floor(Date.now() / 1000 / step) * step;
    const demoCandles: OHLCVCandle[] = [];
    let cursor = cfg.fallbackBase * 0.985;
    for (let i = 120; i >= 0; i--) {
      const t = nowSec - i * step;
      const open = Number(cursor.toFixed(cfg.decimals));
      const delta = (Math.sin(i * 0.31) * 0.004 + Math.cos(i * 0.13) * 0.002) * open;
      const close = Number((open + delta).toFixed(cfg.decimals));
      const high = Number((Math.max(open, close) * 1.0025).toFixed(cfg.decimals));
      const low = Number((Math.min(open, close) * 0.9975).toFixed(cfg.decimals));
      demoCandles.push({
        time: t,
        open,
        high,
        low,
        close,
        volume: Number((1200 + Math.abs(Math.sin(i)) * 2800).toFixed(2)),
      });
      cursor = close;
    }

    const ticker24h = await this.getTicker24h(asset);
    return {
      asset,
      pair: cfg.displayPair,
      timeframe,
      candles: demoCandles,
      ticker24h,
      source: 'DEMO_FALLBACK',
      isLive: false,
      fetchedAt: Date.now(),
    };
  }
}
