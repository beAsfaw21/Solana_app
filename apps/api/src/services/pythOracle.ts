import {
  PYTH_FEED_LIST,
  getFeedByHexId,
  type AssetSymbol,
  type OracleHealth,
  type PricePoint,
} from '../../../../packages/shared/src/index.js';

type CryptoAsset = Exclude<AssetSymbol, 'EVENT'>;

interface HermesParsedFeed {
  id: string;
  price: {
    price: string;
    conf: string;
    expo: number;
    publish_time: number;
  };
}

interface HermesResponse {
  parsed?: HermesParsedFeed[];
}

const DEFAULT_BASELINES: Record<CryptoAsset, number> = {
  SOL: 67.4,
  BTC: 59750.0,
  ETH: 1650.0,
  JUP: 0.222,
};

export class PythOracleService {
  private readonly hermesUrl: string;
  private readonly maxAgeSeconds: number;
  private latestPrices = new Map<CryptoAsset, PricePoint>();
  private history = new Map<CryptoAsset, Array<{ time: number; price: number; confidence: number }>>();
  private pollTimer: NodeJS.Timeout | null = null;
  private lastFetchSucceededAt: number | null = null;
  private lastAttemptAt: number | null = null;
  private lastError: string | null = null;
  private listeners = new Set<(prices: Record<string, PricePoint>) => void>();

  constructor(
    hermesUrl = process.env.PYTH_HERMES_URL || 'https://hermes.pyth.network',
    maxAgeSeconds = Number(process.env.ORACLE_MAX_AGE_SECONDS || 30),
  ) {
    this.hermesUrl = hermesUrl.replace(/\/$/, '');
    this.maxAgeSeconds = maxAgeSeconds;
    this.seedInitialHistory();
  }

  private seedInitialHistory(): void {
    const nowSec = Math.floor(Date.now() / 1000);
    for (const feed of PYTH_FEED_LIST) {
      const base = DEFAULT_BASELINES[feed.symbol];
      const points: Array<{ time: number; price: number; confidence: number }> = [];
      let cursor = base * 0.992;
      for (let i = 90; i >= 1; i--) {
        const t = nowSec - i * 60;
        const wave = Math.sin(i * 0.27) * 0.0018 + Math.cos(i * 0.11) * 0.0011;
        cursor = Number((cursor * (1 + wave)).toFixed(feed.decimals));
        points.push({
          time: t,
          price: cursor,
          confidence: Number((cursor * 0.0008).toFixed(feed.decimals + 1)),
        });
      }
      const firstPrice = points[0]?.price ?? cursor;
      const changePct = Number((((cursor - firstPrice) / firstPrice) * 100).toFixed(2));
      this.history.set(feed.symbol, points);
      this.latestPrices.set(feed.symbol, {
        assetSymbol: feed.symbol,
        price: cursor,
        confidence: Number((cursor * 0.0008).toFixed(feed.decimals + 1)),
        publishTime: nowSec - 60,
        receivedAt: Date.now(),
        source: 'SEEDED_BASELINE',
        isStale: true, // Explicitly marked stale until live Hermes confirms fresh price
        changePct,
      });
    }
  }

  public startPolling(intervalMs = 2500): void {
    if (this.pollTimer) return;
    void this.fetchLatestFromHermes();
    this.pollTimer = setInterval(() => {
      void this.fetchLatestFromHermes();
    }, intervalMs);
  }

  public stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public onTick(listener: (prices: Record<string, PricePoint>) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getOracleHealth(): OracleHealth {
    const nowMs = Date.now();
    if (!this.lastFetchSucceededAt) {
      return {
        status: 'UNAVAILABLE',
        lastSuccessAt: null,
        lastAttemptAt: this.lastAttemptAt,
        lastError: this.lastError || 'Awaiting live Pyth Hermes feed',
      };
    }
    const ageMs = nowMs - this.lastFetchSucceededAt;
    if (ageMs > this.maxAgeSeconds * 1000) {
      return {
        status: 'STALE',
        lastSuccessAt: this.lastFetchSucceededAt,
        lastAttemptAt: this.lastAttemptAt,
        lastError: this.lastError || 'Oracle update exceeded freshness window',
      };
    }
    return {
      status: 'LIVE',
      lastSuccessAt: this.lastFetchSucceededAt,
      lastAttemptAt: this.lastAttemptAt,
      lastError: null,
    };
  }

  public async fetchLatestFromHermes(): Promise<void> {
    const query = PYTH_FEED_LIST.map((f) => `ids[]=${encodeURIComponent(f.feedId)}`).join('&');
    const url = `${this.hermesUrl}/v2/updates/price/latest?${query}&parsed=true`;
    this.lastAttemptAt = Date.now();

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`Pyth Hermes returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as HermesResponse;
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);

      if (!Array.isArray(data.parsed) || data.parsed.length === 0) {
        throw new Error('Hermes response missing parsed feeds');
      }

      for (const item of data.parsed) {
        const feed = getFeedByHexId(item.id);
        if (!feed) continue;
        const expoScale = 10 ** item.price.expo;
        const parsedPrice = Number((Number(item.price.price) * expoScale).toFixed(feed.decimals));
        const parsedConf = Number((Number(item.price.conf) * expoScale).toFixed(feed.decimals + 2));
        const publishTime = item.price.publish_time;
        const isStale = nowSec - publishTime > this.maxAgeSeconds;

        const series = this.history.get(feed.symbol) ?? [];
        const last = series[series.length - 1];
        if (!last || publishTime > last.time) {
          series.push({ time: publishTime, price: parsedPrice, confidence: parsedConf });
          if (series.length > 360) series.shift();
          this.history.set(feed.symbol, series);
        }

        const firstPrice = series[0]?.price ?? parsedPrice;
        const changePct =
          firstPrice > 0
            ? Number((((parsedPrice - firstPrice) / firstPrice) * 100).toFixed(2))
            : 0;

        const point: PricePoint = {
          assetSymbol: feed.symbol,
          price: parsedPrice,
          confidence: parsedConf,
          publishTime,
          receivedAt: nowMs,
          source: 'PYTH_HERMES',
          isStale,
          changePct,
        };

        this.latestPrices.set(feed.symbol, point);
      }

      this.lastFetchSucceededAt = nowMs;
      this.lastError = null;
      this.emitTick();
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Pyth Hermes unreachable';
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);
      for (const [symbol, current] of this.latestPrices.entries()) {
        const stale =
          nowSec - current.publishTime > this.maxAgeSeconds ||
          !this.lastFetchSucceededAt ||
          nowMs - this.lastFetchSucceededAt > this.maxAgeSeconds * 1000;
        if (current.isStale !== stale) {
          this.latestPrices.set(symbol, { ...current, isStale: stale });
        }
      }
      this.emitTick();
    }
  }

  private emitTick(): void {
    const snapshot = this.getLatestSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  public getLatestSnapshot(): Record<string, PricePoint> {
    const nowSec = Math.floor(Date.now() / 1000);
    const out: Record<string, PricePoint> = {};
    for (const [symbol, point] of this.latestPrices.entries()) {
      const stale = nowSec - point.publishTime > this.maxAgeSeconds;
      out[symbol] = { ...point, isStale: point.isStale || stale };
    }
    return out;
  }

  public getPrice(asset: CryptoAsset): PricePoint {
    const existing = this.latestPrices.get(asset);
    if (!existing) {
      throw new Error(`Unsupported price feed asset: ${asset}`);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      ...existing,
      isStale: existing.isStale || nowSec - existing.publishTime > this.maxAgeSeconds,
    };
  }

  public getHistory(asset: CryptoAsset): Array<{ time: number; price: number; confidence: number }> {
    return [...(this.history.get(asset) ?? [])];
  }

  public setPriceForTest(
    asset: CryptoAsset,
    price: number,
    confidence = 0.05,
    publishTime = Math.floor(Date.now() / 1000),
  ): void {
    const point: PricePoint = {
      assetSymbol: asset,
      price,
      confidence,
      publishTime,
      receivedAt: Date.now(),
      source: 'PYTH_HERMES',
      isStale: Math.floor(Date.now() / 1000) - publishTime > this.maxAgeSeconds,
      changePct: 0,
    };
    this.latestPrices.set(asset, point);
    this.lastFetchSucceededAt = Date.now();
    this.lastError = null;
    const series = this.history.get(asset) ?? [];
    series.push({ time: publishTime, price, confidence });
    this.history.set(asset, series);
  }
}
