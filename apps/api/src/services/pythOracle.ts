import { PYTH_FEED_LIST, getFeedByHexId, type AssetSymbol, type PricePoint } from '../../../../packages/shared/src/index.js';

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
  SOL: 184.5,
  BTC: 96400.0,
  ETH: 3420.0,
  JUP: 1.18,
};

export class PythOracleService {
  private readonly hermesUrl: string;
  private readonly maxAgeSeconds: number;
  private latestPrices = new Map<CryptoAsset, PricePoint>();
  private history = new Map<CryptoAsset, Array<{ time: number; price: number; confidence: number }>>();
  private pollTimer: NodeJS.Timeout | null = null;
  private lastFetchSucceededAt = 0;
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
      this.history.set(feed.symbol, points);
      this.latestPrices.set(feed.symbol, {
        assetSymbol: feed.symbol,
        price: cursor,
        confidence: Number((cursor * 0.0008).toFixed(feed.decimals + 1)),
        publishTime: nowSec - 60,
        receivedAt: Date.now(),
        source: 'PYTH_HERMES',
        isStale: true, // Marked stale until live Hermes fetch confirms fresh data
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

  public async fetchLatestFromHermes(): Promise<void> {
    const query = PYTH_FEED_LIST.map((f) => `ids[]=${encodeURIComponent(f.feedId)}`).join('&');
    const url = `${this.hermesUrl}/v2/updates/price/latest?${query}&parsed=true`;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`Hermes HTTP ${response.status}`);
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

        const point: PricePoint = {
          assetSymbol: feed.symbol,
          price: parsedPrice,
          confidence: parsedConf,
          publishTime,
          receivedAt: nowMs,
          source: 'PYTH_HERMES',
          isStale,
        };

        this.latestPrices.set(feed.symbol, point);

        const series = this.history.get(feed.symbol) ?? [];
        const last = series[series.length - 1];
        if (!last || publishTime > last.time) {
          series.push({ time: publishTime, price: parsedPrice, confidence: parsedConf });
          if (series.length > 360) series.shift();
          this.history.set(feed.symbol, series);
        }
      }

      this.lastFetchSucceededAt = nowMs;
      this.emitTick();
    } catch {
      // Mark existing feeds stale if Hermes has been unreachable past maxAgeSeconds
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);
      for (const [symbol, current] of this.latestPrices.entries()) {
        const stale = nowSec - current.publishTime > this.maxAgeSeconds || nowMs - this.lastFetchSucceededAt > this.maxAgeSeconds * 1000;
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

  // Used by unit tests to inject deterministic fresh oracle ticks
  public setPriceForTest(asset: CryptoAsset, price: number, confidence = 0.05, publishTime = Math.floor(Date.now() / 1000)): void {
    const point: PricePoint = {
      assetSymbol: asset,
      price,
      confidence,
      publishTime,
      receivedAt: Date.now(),
      source: 'PYTH_HERMES',
      isStale: Math.floor(Date.now() / 1000) - publishTime > this.maxAgeSeconds,
    };
    this.latestPrices.set(asset, point);
    const series = this.history.get(asset) ?? [];
    series.push({ time: publishTime, price, confidence });
    this.history.set(asset, series);
  }
}
