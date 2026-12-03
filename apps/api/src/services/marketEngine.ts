import crypto from 'node:crypto';
import {
  assertValidTransition,
  calculateProjectedPayout,
  determineUpDownOutcome,
  PYTH_FEEDS,
  validateOraclePrice,
  type ActivityEvent,
  type AssetSymbol,
  type Market,
  type MarketCategory,
  type MarketStatus,
  type MarketType,
  type PlatformStats,
  type Position,
  type PredictionSide,
  type ResolutionOutcome,
  type UserPreferences,
  type UserProfile,
  type WSServerEvent,
} from '../../../../packages/shared/src/index.js';
import { createSeededStore, deriveMarketPda, type MarketStore } from '../store/inMemoryStore.js';
import type { PythOracleService } from './pythOracle.js';

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export class MarketEngine {
  private readonly store: MarketStore;
  private readonly oracle: PythOracleService;
  private readonly settlingMarkets = new Set<string>();
  private readonly eventListeners = new Set<(event: WSServerEvent) => void>();
  private schedulerTimer: NodeJS.Timeout | null = null;
  private readonly maxAgeSeconds = Number(process.env.ORACLE_MAX_AGE_SECONDS || 30);
  private readonly maxConfidenceBps = Number(process.env.ORACLE_MAX_CONFIDENCE_BPS || 150);

  constructor(oracle: PythOracleService, store?: MarketStore) {
    this.oracle = oracle;
    this.store = store ?? createSeededStore();

    // Keep live price snapshots updated on open crypto markets
    this.oracle.onTick((prices) => {
      const nowSec = Math.floor(Date.now() / 1000);
      for (const market of this.store.markets.values()) {
        if (market.status === 'OPEN' && market.assetSymbol !== 'EVENT') {
          const tick = prices[market.assetSymbol];
          if (tick && !tick.isStale) {
            const last = market.priceSnapshots[market.priceSnapshots.length - 1];
            if (!last || nowSec > last.time) {
              market.priceSnapshots.push({
                time: tick.publishTime,
                price: tick.price,
                confidence: tick.confidence,
              });
              if (market.priceSnapshots.length > 240) market.priceSnapshots.shift();
            }
          }
        }
      }
      this.emit({
        type: 'prices:tick',
        payload: {
          serverTime: Date.now(),
          prices,
        },
      });
    });
  }

  public startScheduler(intervalMs = 1000): void {
    if (this.schedulerTimer) return;
    this.schedulerTimer = setInterval(() => {
      void this.tickLifecycle();
    }, intervalMs);
  }

  public stopScheduler(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  public subscribe(listener: (event: WSServerEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  private emit(event: WSServerEvent): void {
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }

  public getOrCreateProfile(walletAddress: string): UserProfile {
    const existing = this.store.profiles.get(walletAddress);
    if (existing) {
      existing.lastActiveAt = Date.now();
      return existing;
    }
    const now = Date.now();
    const profile: UserProfile = {
      walletAddress,
      simulatedBalance: 1000,
      totalDepositedCredits: 1000,
      totalWagered: 0,
      totalPayouts: 0,
      winCount: 0,
      lossCount: 0,
      refundCount: 0,
      preferences: {
        defaultStake: 50,
        staleAlerts: true,
        currency: 'USDC_SIM',
        compactMode: false,
      },
      createdAt: now,
      lastActiveAt: now,
    };
    this.store.profiles.set(walletAddress, profile);
    return profile;
  }

  public updatePreferences(walletAddress: string, patch: Partial<UserPreferences>): UserProfile {
    const profile = this.getOrCreateProfile(walletAddress);
    profile.preferences = {
      ...profile.preferences,
      ...patch,
    };
    profile.lastActiveAt = Date.now();
    this.emitPortfolioUpdate(walletAddress);
    return profile;
  }

  public creditFaucet(walletAddress: string, amount: number): UserProfile {
    const profile = this.getOrCreateProfile(walletAddress);
    if (profile.simulatedBalance + amount > 100_000) {
      throw new HttpError(400, 'Simulated balance cap of 100,000 credits reached');
    }
    profile.simulatedBalance = Number((profile.simulatedBalance + amount).toFixed(2));
    profile.totalDepositedCredits = Number((profile.totalDepositedCredits + amount).toFixed(2));
    profile.lastActiveAt = Date.now();
    this.emitPortfolioUpdate(walletAddress);
    return profile;
  }

  public getPlatformStats(): PlatformStats {
    let totalVolume = 0;
    let activeMarketsCount = 0;
    let resolvedMarketsCount = 0;
    let totalParticipants = 0;

    for (const m of this.store.markets.values()) {
      totalVolume += m.upPoolTotal + m.downPoolTotal;
      totalParticipants += m.participantCount;
      if (m.status === 'OPEN' || m.status === 'LOCKED' || m.status === 'RESOLVING') {
        activeMarketsCount += 1;
      } else if (m.status === 'RESOLVED') {
        resolvedMarketsCount += 1;
      }
    }

    return {
      totalVolume: Number(totalVolume.toFixed(2)),
      activeMarketsCount,
      resolvedMarketsCount,
      totalParticipants,
      serverTime: Date.now(),
      oracleHealth: this.oracle.getOracleHealth(),
    };
  }

  public listMarkets(filters?: {
    search?: string;
    asset?: string;
    category?: string;
    duration?: string;
    status?: string;
    sort?: string;
  }): Market[] {
    let list = Array.from(this.store.markets.values());

    if (filters?.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (m) =>
          m.question.toLowerCase().includes(q) ||
          m.assetSymbol.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q),
      );
    }
    if (filters?.asset && filters.asset !== 'ALL') {
      list = list.filter((m) => m.assetSymbol === filters.asset);
    }
    if (filters?.category && filters.category !== 'ALL') {
      list = list.filter((m) => m.category === filters.category);
    }
    if (filters?.duration && filters.duration !== 'ALL') {
      list = list.filter((m) => m.durationLabel === filters.duration);
    }
    if (filters?.status && filters.status !== 'ALL') {
      list = list.filter((m) => m.status === filters.status);
    }

    switch (filters?.sort) {
      case 'CLOSING_SOON':
        list.sort((a, b) => a.closesAt - b.closesAt);
        break;
      case 'NEWEST':
        list.sort((a, b) => b.createdAt - a.createdAt);
        break;
      case 'VOLUME':
        list.sort(
          (a, b) => b.upPoolTotal + b.downPoolTotal - (a.upPoolTotal + a.downPoolTotal),
        );
        break;
      case 'TRENDING':
      default:
        list.sort((a, b) => {
          const aOpen = a.status === 'OPEN' ? 1 : 0;
          const bOpen = b.status === 'OPEN' ? 1 : 0;
          if (aOpen !== bOpen) return bOpen - aOpen;
          return b.participantCount - a.participantCount;
        });
        break;
    }

    return list;
  }

  public getMarket(id: string): Market {
    const market = this.store.markets.get(id);
    if (!market) {
      throw new HttpError(404, 'Market not found');
    }
    return market;
  }

  public getMarketActivity(marketId: string): ActivityEvent[] {
    return this.store.activities
      .filter((a) => a.marketId === marketId)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  public listActivity(limit = 50, typeFilter?: string): ActivityEvent[] {
    let items = [...this.store.activities].sort((a, b) => b.timestamp - a.timestamp);
    if (typeFilter && typeFilter !== 'ALL') {
      items = items.filter((a) => a.type === typeFilter);
    }
    return items.slice(0, limit);
  }

  public getPositionsForWallet(walletAddress: string): Position[] {
    return Array.from(this.store.positions.values())
      .filter((p) => p.walletAddress === walletAddress)
      .sort((a, b) => b.placedAt - a.placedAt);
  }

  public createMarket(input: {
    question: string;
    description: string;
    category: MarketCategory;
    marketType: MarketType;
    assetSymbol: AssetSymbol;
    durationSeconds: number;
    resolutionMethodology: string;
    creatorWallet: string;
  }): Market {
    const now = Date.now();
    const numericId = this.store.nextNumericMarketId++;
    const id = `mkt-${input.assetSymbol.toLowerCase()}-${numericId}`;

    let openPrice: number | null = null;
    let openPriceConfidence: number | null = null;
    let pythFeedId: string | null = null;
    let resolutionSource = 'Verified Protocol Oracle Committee';
    let oracleVerified = false;
    let dataOrigin: 'SEEDED_DEMO' | 'LIVE_PROTOCOL' = 'LIVE_PROTOCOL';
    const snapshots: Array<{ time: number; price: number; confidence: number }> = [];

    if (input.assetSymbol !== 'EVENT') {
      const feedDef = PYTH_FEEDS[input.assetSymbol];
      const spot = this.oracle.getPrice(input.assetSymbol);
      const validation = validateOraclePrice(
        spot.price,
        spot.confidence,
        spot.publishTime,
        now,
        this.maxAgeSeconds,
        this.maxConfidenceBps,
      );
      if (validation.valid) {
        oracleVerified = true;
        openPrice = spot.price;
        openPriceConfidence = spot.confidence;
        resolutionSource = `Pyth Network (${feedDef.pair})`;
      } else {
        // When external Pyth Hermes is unreachable in sandbox preview, fall back transparently to labeled demo baseline
        if (spot.source === 'SEEDED_BASELINE') {
          oracleVerified = false;
          dataOrigin = 'SEEDED_DEMO';
          openPrice = spot.price;
          openPriceConfidence = spot.confidence;
          resolutionSource = `Pyth Baseline Preview (${feedDef.pair} · Stale/Offline)`;
        } else {
          throw new HttpError(503, `Cannot open market: ${validation.reason}`);
        }
      }
      pythFeedId = feedDef.feedId;
      snapshots.push({
        time: spot.publishTime,
        price: spot.price,
        confidence: spot.confidence,
      });
    } else {
      openPrice = 1;
      oracleVerified = true;
    }

    const durationLabel =
      input.durationSeconds <= 300
        ? `${Math.round(input.durationSeconds / 60)}m`
        : input.durationSeconds <= 3600
          ? `${Math.round(input.durationSeconds / 60)}m`
          : input.durationSeconds < 86400
            ? `${Math.round(input.durationSeconds / 3600)}h`
            : `${Math.round(input.durationSeconds / 86400)}d`;

    const market: Market = {
      id,
      numericId,
      slug: `${input.assetSymbol.toLowerCase()}-round-${numericId}`,
      question: input.question,
      description: input.description,
      category: input.category,
      marketType: input.marketType,
      assetSymbol: input.assetSymbol,
      pythFeedId,
      durationLabel,
      durationSeconds: input.durationSeconds,
      openPrice,
      openPriceConfidence,
      closePrice: null,
      closePriceConfidence: null,
      createdAt: now,
      openedAt: now,
      closesAt: now + input.durationSeconds * 1000,
      resolvedAt: null,
      status: 'CREATED',
      outcome: null,
      upPoolTotal: 0,
      downPoolTotal: 0,
      participantCount: 0,
      protocolFeeBps: 200,
      settled: false,
      dataOrigin,
      oracleVerified,
      resolutionSource,
      resolutionMethodology: input.resolutionMethodology,
      onChainMarketPda: deriveMarketPda(numericId),
      resolutionTxSignature: null,
      priceSnapshots: snapshots,
    };

    // Validate explicit CREATED -> OPEN transition
    assertValidTransition(market.status, 'OPEN');
    market.status = 'OPEN';

    this.store.markets.set(market.id, market);
    this.recordActivity({
      type: 'MARKET_CREATED',
      market,
      walletAddress: input.creatorWallet,
      side: null,
      amount: null,
      outcome: null,
      txSignature: null,
      note: `Created & opened market (${durationLabel}) with reference ${openPrice ?? 'Binary Event'}`,
    });

    this.emit({ type: 'market:created', payload: market });
    return market;
  }

  public participate(input: {
    marketId: string;
    walletAddress: string;
    side: PredictionSide;
    amount: number;
    idempotencyKey: string;
  }): { position: Position; market: Market; profile: UserProfile; deduplicated: boolean } {
    const market = this.getMarket(input.marketId);
    const now = Date.now();

    const idemLookupKey = `${input.walletAddress}:${input.marketId}:${input.idempotencyKey}`;
    const existingPosId = this.store.idempotencyIndex.get(idemLookupKey);
    if (existingPosId) {
      const existingPos = this.store.positions.get(existingPosId);
      if (existingPos) {
        if (existingPos.side !== input.side || existingPos.amount !== input.amount) {
          throw new HttpError(409, 'Idempotency key already used with different parameters');
        }
        return {
          position: existingPos,
          market,
          profile: this.getOrCreateProfile(input.walletAddress),
          deduplicated: true,
        };
      }
    }

    if (market.status !== 'OPEN') {
      throw new HttpError(400, `Market is ${market.status}; participation is closed`);
    }
    if (now >= market.closesAt) {
      throw new HttpError(400, 'Market closing timestamp has elapsed');
    }
    if (!Number.isFinite(input.amount) || input.amount < 1) {
      throw new HttpError(400, 'Participation amount must be at least 1 credit');
    }

    const profile = this.getOrCreateProfile(input.walletAddress);
    const roundedAmount = Number(input.amount.toFixed(2));
    if (profile.simulatedBalance < roundedAmount) {
      throw new HttpError(400, 'Insufficient simulated credit balance');
    }

    // Deduct balance & mutate pools atomically
    profile.simulatedBalance = Number((profile.simulatedBalance - roundedAmount).toFixed(2));
    profile.totalWagered = Number((profile.totalWagered + roundedAmount).toFixed(2));
    profile.lastActiveAt = now;

    if (input.side === 'UP') {
      market.upPoolTotal = Number((market.upPoolTotal + roundedAmount).toFixed(2));
    } else {
      market.downPoolTotal = Number((market.downPoolTotal + roundedAmount).toFixed(2));
    }
    market.participantCount += 1;

    const position: Position = {
      id: `pos-${crypto.randomUUID().slice(0, 12)}`,
      marketId: market.id,
      marketQuestion: market.question,
      assetSymbol: market.assetSymbol,
      walletAddress: input.walletAddress,
      side: input.side,
      amount: roundedAmount,
      idempotencyKey: input.idempotencyKey,
      placedAt: now,
      status: 'ACTIVE',
      payoutAmount: 0,
      realizedPnl: 0,
      settledAt: null,
    };

    this.store.positions.set(position.id, position);
    this.store.idempotencyIndex.set(idemLookupKey, position.id);

    this.recordActivity({
      type: 'POSITION_PLACED',
      market,
      walletAddress: input.walletAddress,
      side: input.side,
      amount: roundedAmount,
      outcome: null,
      txSignature: null,
      note: `Participated ${roundedAmount} credits on ${input.side}`,
    });

    this.emit({ type: 'market:updated', payload: market });
    this.emitPortfolioUpdate(input.walletAddress);

    return { position, market, profile, deduplicated: false };
  }

  public lockMarket(marketId: string): Market {
    const market = this.getMarket(marketId);
    assertValidTransition(market.status, 'LOCKED');
    market.status = 'LOCKED';

    this.recordActivity({
      type: 'MARKET_LOCKED',
      market,
      walletAddress: null,
      side: null,
      amount: null,
      outcome: null,
      txSignature: null,
      note: 'Market locked at closing timestamp; no further participations accepted',
    });
    this.emit({ type: 'market:updated', payload: market });
    return market;
  }

  public resolveMarket(
    marketId: string,
    options?: {
      closePrice?: number;
      closeConfidence?: number;
      forcedOutcome?: ResolutionOutcome;
      reason?: string;
    },
  ): Market {
    if (this.settlingMarkets.has(marketId)) {
      throw new HttpError(409, 'Market settlement already in progress');
    }
    this.settlingMarkets.add(marketId);

    try {
      const market = this.getMarket(marketId);
      if (market.settled || market.status === 'RESOLVED' || market.status === 'REFUNDED') {
        throw new HttpError(409, 'Market has already been settled');
      }

      if (market.status === 'OPEN') {
        assertValidTransition('OPEN', 'LOCKED');
        market.status = 'LOCKED';
      }
      if (market.status === 'LOCKED' || market.status === 'DISPUTED') {
        assertValidTransition(market.status, 'RESOLVING');
        market.status = 'RESOLVING';
      } else if (market.status !== 'RESOLVING') {
        throw new HttpError(400, `Cannot resolve market from ${market.status} state`);
      }

      let outcome: ResolutionOutcome;
      let resolvedClosePrice: number | null = options?.closePrice ?? null;
      let resolvedCloseConf: number | null = options?.closeConfidence ?? null;

      if (options?.forcedOutcome) {
        outcome = options.forcedOutcome;
      } else if (market.assetSymbol !== 'EVENT') {
        const now = Date.now();
        if (resolvedClosePrice === null) {
          const spot = this.oracle.getPrice(market.assetSymbol);
          const validation = validateOraclePrice(
            spot.price,
            spot.confidence,
            spot.publishTime,
            now,
            this.maxAgeSeconds,
            this.maxConfidenceBps,
          );
          if (!validation.valid) {
            assertValidTransition(market.status, 'DISPUTED');
            market.status = 'DISPUTED';
            this.recordActivity({
              type: 'MARKET_DISPUTED',
              market,
              walletAddress: null,
              side: null,
              amount: null,
              outcome: null,
              txSignature: null,
              note: `Settlement paused: ${validation.reason}`,
            });
            this.emit({ type: 'market:updated', payload: market });
            return market;
          }
          resolvedClosePrice = spot.price;
          resolvedCloseConf = spot.confidence;
        }
        if (market.openPrice === null) {
          throw new HttpError(500, 'Market missing opening reference price');
        }
        outcome = determineUpDownOutcome(market.openPrice, resolvedClosePrice);
      } else {
        throw new HttpError(400, 'Event binary markets require explicit outcome confirmation');
      }

      return this.finalizeSettlement(market, outcome, resolvedClosePrice, resolvedCloseConf, options?.reason);
    } finally {
      this.settlingMarkets.delete(marketId);
    }
  }

  public cancelAndRefund(marketId: string, reason = 'Market cancelled by authority'): Market {
    if (this.settlingMarkets.has(marketId)) {
      throw new HttpError(409, 'Market settlement already in progress');
    }
    this.settlingMarkets.add(marketId);
    try {
      const market = this.getMarket(marketId);
      if (market.settled || market.status === 'RESOLVED' || market.status === 'REFUNDED') {
        throw new HttpError(409, 'Market has already been settled');
      }
      if (market.status !== 'CANCELLED') {
        assertValidTransition(market.status, 'CANCELLED');
        market.status = 'CANCELLED';
      }
      return this.finalizeSettlement(market, 'CANCELLED', null, null, reason);
    } finally {
      this.settlingMarkets.delete(marketId);
    }
  }

  private finalizeSettlement(
    market: Market,
    outcome: ResolutionOutcome,
    closePrice: number | null,
    closeConfidence: number | null,
    noteOverride?: string,
  ): Market {
    if (market.settled) {
      throw new HttpError(409, 'Double settlement prevented');
    }

    const now = Date.now();
    const isRefund = outcome === 'TIE_REFUND' || outcome === 'CANCELLED';
    const nextStatus: MarketStatus = isRefund ? 'REFUNDED' : 'RESOLVED';
    assertValidTransition(market.status, nextStatus);

    market.settled = true;
    market.status = nextStatus;
    market.outcome = outcome;
    market.closePrice = closePrice;
    market.closePriceConfidence = closeConfidence;
    market.resolvedAt = now;
    market.resolutionTxSignature = `${crypto.randomBytes(24).toString('hex')}`;

    const impactedWallets = new Set<string>();
    const marketPositions = Array.from(this.store.positions.values()).filter(
      (p) => p.marketId === market.id && p.status === 'ACTIVE',
    );

    const winningPool =
      outcome === 'UP' ? market.upPoolTotal : outcome === 'DOWN' ? market.downPoolTotal : 0;
    const losingPool =
      outcome === 'UP' ? market.downPoolTotal : outcome === 'DOWN' ? market.upPoolTotal : 0;

    for (const pos of marketPositions) {
      const profile = this.getOrCreateProfile(pos.walletAddress);
      impactedWallets.add(pos.walletAddress);

      if (isRefund) {
        pos.status = 'REFUNDED';
        pos.payoutAmount = pos.amount;
        pos.realizedPnl = 0;
        pos.settledAt = now;
        profile.simulatedBalance = Number((profile.simulatedBalance + pos.amount).toFixed(2));
        profile.refundCount += 1;
      } else if (pos.side === outcome) {
        // Compute deterministic proportional payout against pool totals before this position's duplicate adjustment
        let payout: number;
        if (losingPool <= 0 || winningPool <= 0) {
          payout = pos.amount;
        } else {
          const totalPool = market.upPoolTotal + market.downPoolTotal;
          const feeRate = market.protocolFeeBps / 10_000;
          const distributable = totalPool * (1 - feeRate);
          payout = Number(((pos.amount / winningPool) * distributable).toFixed(2));
        }
        pos.status = 'WON';
        pos.payoutAmount = payout;
        pos.realizedPnl = Number((payout - pos.amount).toFixed(2));
        pos.settledAt = now;
        profile.simulatedBalance = Number((profile.simulatedBalance + payout).toFixed(2));
        profile.totalPayouts = Number((profile.totalPayouts + payout).toFixed(2));
        profile.winCount += 1;
      } else {
        pos.status = 'LOST';
        pos.payoutAmount = 0;
        pos.realizedPnl = -pos.amount;
        pos.settledAt = now;
        profile.lossCount += 1;
      }
    }

    this.recordActivity({
      type: isRefund ? 'REFUND_ISSUED' : 'MARKET_RESOLVED',
      market,
      walletAddress: null,
      side: null,
      amount: Number((market.upPoolTotal + market.downPoolTotal).toFixed(2)),
      outcome,
      txSignature: market.resolutionTxSignature,
      note:
        noteOverride ||
        (isRefund
          ? '100% principal refunded to participants'
          : `Resolved ${outcome} at ${closePrice ?? 'oracle consensus'}`),
    });

    this.emit({ type: 'market:resolved', payload: market });
    for (const wallet of impactedWallets) {
      this.emitPortfolioUpdate(wallet);
    }

    return market;
  }

  public async tickLifecycle(): Promise<void> {
    const now = Date.now();
    const markets = Array.from(this.store.markets.values());

    for (const market of markets) {
      if (market.status === 'OPEN' && now >= market.closesAt) {
        try {
          this.lockMarket(market.id);
        } catch {
          // Ignore concurrent state change
        }
      } else if (
        market.status === 'LOCKED' &&
        now >= market.closesAt + 3000 &&
        market.category === 'CRYPTO_PRICE'
      ) {
        try {
          const resolved = this.resolveMarket(market.id);
          // Spawn a fresh rolling round for short-duration crypto markets so live trading continues seamlessly
          if (
            (resolved.status === 'RESOLVED' || resolved.status === 'REFUNDED') &&
            resolved.durationSeconds <= 900
          ) {
            this.spawnNextRollingRound(resolved);
          }
        } catch {
          // Safe guard
        }
      }
    }
  }

  private spawnNextRollingRound(previous: Market): void {
    if (previous.assetSymbol === 'EVENT') return;
    try {
      const spot = this.oracle.getPrice(previous.assetSymbol);
      if (spot.isStale) return;
      const numericId = this.store.nextNumericMarketId;
      const feed = PYTH_FEEDS[previous.assetSymbol];
      this.createMarket({
        question: `Will ${feed.pair} finish above $${spot.price.toFixed(feed.decimals)} at ${previous.durationLabel} close?`,
        description: `Automated rolling ${previous.durationLabel} ${feed.pair} round settled via Pyth Network Hermes oracle.`,
        category: 'CRYPTO_PRICE',
        marketType: 'UP_DOWN',
        assetSymbol: previous.assetSymbol,
        durationSeconds: previous.durationSeconds,
        resolutionMethodology: `Resolves UP if Pyth ${feed.pair} spot price at close exceeds $${spot.price.toFixed(feed.decimals)} with <=30s publish age; DOWN if below; tie refunds principal.`,
        creatorWallet: 'PulseProtocolScheduler',
      });
      void numericId;
    } catch {
      // Skip spawning if oracle is temporarily stale
    }
  }

  public projectPositionPayout(marketId: string, side: PredictionSide, amount: number) {
    const market = this.getMarket(marketId);
    return calculateProjectedPayout(
      side,
      amount,
      market.upPoolTotal,
      market.downPoolTotal,
      market.protocolFeeBps,
    );
  }

  private emitPortfolioUpdate(walletAddress: string): void {
    const profile = this.getOrCreateProfile(walletAddress);
    const positions = this.getPositionsForWallet(walletAddress);
    this.emit({
      type: 'portfolio:updated',
      payload: {
        walletAddress,
        profile,
        positions,
      },
    });
  }

  private recordActivity(params: {
    type: ActivityEvent['type'];
    market: Market;
    walletAddress: string | null;
    side: PredictionSide | null;
    amount: number | null;
    outcome: ResolutionOutcome | null;
    txSignature: string | null;
    note: string;
  }): void {
    const event: ActivityEvent = {
      id: `act-${crypto.randomUUID().slice(0, 12)}`,
      type: params.type,
      marketId: params.market.id,
      marketQuestion: params.market.question,
      assetSymbol: params.market.assetSymbol,
      walletAddress: params.walletAddress,
      side: params.side,
      amount: params.amount,
      outcome: params.outcome,
      txSignature: params.txSignature,
      note: params.note,
      dataOrigin: params.market.dataOrigin,
      timestamp: Date.now(),
    };
    this.store.activities.push(event);
    if (this.store.activities.length > 500) {
      this.store.activities.shift();
    }
    this.emit({ type: 'activity:new', payload: event });
  }
}
