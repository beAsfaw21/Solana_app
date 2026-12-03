import type {
  MarketStatus,
  PredictionSide,
  ResolutionOutcome,
} from './types.js';

export const ALLOWED_TRANSITIONS: Record<MarketStatus, MarketStatus[]> = {
  CREATED: ['OPEN', 'CANCELLED'],
  OPEN: ['LOCKED', 'CANCELLED', 'DISPUTED'],
  LOCKED: ['RESOLVING', 'CANCELLED', 'DISPUTED'],
  RESOLVING: ['RESOLVED', 'DISPUTED', 'CANCELLED'],
  RESOLVED: [],
  CANCELLED: ['REFUNDED'],
  DISPUTED: ['RESOLVING', 'CANCELLED', 'REFUNDED'],
  REFUNDED: [],
};

export function canTransition(from: MarketStatus, to: MarketStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertValidTransition(from: MarketStatus, to: MarketStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid market state transition: ${from} -> ${to}`);
  }
}

export interface ImpliedProbabilities {
  upProbability: number; // 0 to 100
  downProbability: number; // 0 to 100
  totalPool: number;
}

export function calculateImpliedProbabilities(
  upPoolTotal: number,
  downPoolTotal: number,
): ImpliedProbabilities {
  const totalPool = upPoolTotal + downPoolTotal;
  if (totalPool <= 0) {
    return { upProbability: 50, downProbability: 50, totalPool: 0 };
  }
  const upProbability = Number(((upPoolTotal / totalPool) * 100).toFixed(1));
  const downProbability = Number((100 - upProbability).toFixed(1));
  return { upProbability, downProbability, totalPool };
}

export interface ProjectedPayout {
  side: PredictionSide;
  stakeAmount: number;
  projectedPoolTotal: number;
  projectedSidePool: number;
  impliedProbabilityAfterStake: number;
  projectedGrossPayout: number;
  projectedNetProfit: number;
  feeAmount: number;
}

/**
 * Deterministic pool-share payout projection.
 * Winning side shares the total pool minus protocol fee proportionally by stake.
 * If only one side has participation, principal is returned without fee dilution.
 */
export function calculateProjectedPayout(
  side: PredictionSide,
  stakeAmount: number,
  currentUpPool: number,
  currentDownPool: number,
  protocolFeeBps: number = 200,
): ProjectedPayout {
  if (!Number.isFinite(stakeAmount) || stakeAmount <= 0) {
    throw new Error('Stake amount must be a positive finite number');
  }
  const safeUp = Math.max(0, currentUpPool);
  const safeDown = Math.max(0, currentDownPool);
  const nextUp = side === 'UP' ? safeUp + stakeAmount : safeUp;
  const nextDown = side === 'DOWN' ? safeDown + stakeAmount : safeDown;
  const projectedPoolTotal = nextUp + nextDown;
  const projectedSidePool = side === 'UP' ? nextUp : nextDown;
  const oppositePool = side === 'UP' ? nextDown : nextUp;

  const impliedProbabilityAfterStake =
    projectedPoolTotal > 0
      ? Number(((projectedSidePool / projectedPoolTotal) * 100).toFixed(1))
      : 50;

  if (oppositePool <= 0) {
    return {
      side,
      stakeAmount,
      projectedPoolTotal,
      projectedSidePool,
      impliedProbabilityAfterStake,
      projectedGrossPayout: Number(stakeAmount.toFixed(2)),
      projectedNetProfit: 0,
      feeAmount: 0,
    };
  }

  const feeRate = Math.max(0, Math.min(1000, protocolFeeBps)) / 10_000;
  const distributablePool = projectedPoolTotal * (1 - feeRate);
  const feeAmount = Number((projectedPoolTotal * feeRate).toFixed(2));
  const shareRatio = stakeAmount / projectedSidePool;
  const projectedGrossPayout = Number((distributablePool * shareRatio).toFixed(2));
  const projectedNetProfit = Number((projectedGrossPayout - stakeAmount).toFixed(2));

  return {
    side,
    stakeAmount,
    projectedPoolTotal,
    projectedSidePool,
    impliedProbabilityAfterStake,
    projectedGrossPayout,
    projectedNetProfit,
    feeAmount,
  };
}

export function determineUpDownOutcome(
  openPrice: number,
  closePrice: number,
): Exclude<ResolutionOutcome, 'CANCELLED'> {
  if (!Number.isFinite(openPrice) || !Number.isFinite(closePrice)) {
    throw new Error('Invalid reference or resolution price');
  }
  if (closePrice > openPrice) return 'UP';
  if (closePrice < openPrice) return 'DOWN';
  return 'TIE_REFUND';
}

export interface OracleValidationResult {
  valid: boolean;
  reason?: string;
  ageSeconds: number;
  confidenceBps: number;
}

export function validateOraclePrice(
  price: number,
  confidence: number,
  publishTimeSeconds: number,
  nowMs: number,
  maxAgeSeconds: number = 30,
  maxConfidenceBps: number = 150,
): OracleValidationResult {
  const ageSeconds = Math.max(0, Math.floor(nowMs / 1000) - publishTimeSeconds);
  const confidenceBps =
    price > 0 ? Math.round((confidence / Math.abs(price)) * 10_000) : 10_000;

  if (!Number.isFinite(price) || price <= 0) {
    return { valid: false, reason: 'Oracle price must be positive', ageSeconds, confidenceBps };
  }
  if (ageSeconds > maxAgeSeconds) {
    return {
      valid: false,
      reason: `Oracle feed is stale (${ageSeconds}s > ${maxAgeSeconds}s max)`,
      ageSeconds,
      confidenceBps,
    };
  }
  if (confidenceBps > maxConfidenceBps) {
    return {
      valid: false,
      reason: `Oracle confidence interval too wide (${confidenceBps} bps > ${maxConfidenceBps} bps)`,
      ageSeconds,
      confidenceBps,
    };
  }
  return { valid: true, ageSeconds, confidenceBps };
}
