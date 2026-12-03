import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Lock,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  calculateImpliedProbabilities,
  calculateProjectedPayout,
  type Market,
  type Position,
  type PredictionSide,
} from '@pulse/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { usePulse } from '@/contexts/PulseContext';
import { pulseApi } from '@/lib/api';
import { formatCredits } from '@/lib/utils';

interface ParticipationPanelProps {
  market: Market;
  userPositions: Position[];
  onParticipated: () => Promise<void>;
}

const PRESET_STAKES = [25, 50, 100, 250];
const BALANCE_PCTS = [
  { label: '10%', factor: 0.1 },
  { label: '25%', factor: 0.25 },
  { label: '50%', factor: 0.5 },
  { label: 'Max', factor: 1 },
];

type TxFeedback =
  | { state: 'idle' }
  | { state: 'pending'; message: string }
  | { state: 'confirmed'; message: string }
  | { state: 'failed'; message: string };

export function ParticipationPanel({
  market,
  userPositions,
  onParticipated,
}: ParticipationPanelProps) {
  const { session, profile, setAuthModalOpen, serverNow } = usePulse();
  const [side, setSide] = useState<PredictionSide>('UP');
  const [amountInput, setAmountInput] = useState<string>(
    String(profile?.preferences.defaultStake ?? 50),
  );
  const [txFeedback, setTxFeedback] = useState<TxFeedback>({ state: 'idle' });

  const numericAmount = Number(amountInput);
  const isMarketOpen = market.status === 'OPEN' && serverNow < market.closesAt;
  const submitting = txFeedback.state === 'pending';

  const { upProbability, downProbability, totalPool } = calculateImpliedProbabilities(
    market.upPoolTotal,
    market.downPoolTotal,
  );

  const projection = useMemo(() => {
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return null;
    try {
      return calculateProjectedPayout(
        side,
        numericAmount,
        market.upPoolTotal,
        market.downPoolTotal,
        market.protocolFeeBps,
      );
    } catch {
      return null;
    }
  }, [side, numericAmount, market.upPoolTotal, market.downPoolTotal, market.protocolFeeBps]);

  const activeUserTotal = userPositions.reduce((acc, p) => acc + p.amount, 0);

  const applyBalancePct = (factor: number) => {
    if (!profile) return;
    const computed = Math.max(1, Math.min(50000, Math.floor(profile.simulatedBalance * factor)));
    setAmountInput(String(computed));
    setTxFeedback({ state: 'idle' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) {
      setAuthModalOpen(true);
      return;
    }
    if (!isMarketOpen) {
      const msg = `Market is ${market.status} and no longer accepts participation.`;
      setTxFeedback({ state: 'failed', message: msg });
      toast.error(msg);
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      const msg = 'Enter a valid amount of at least 1 simulated credit.';
      setTxFeedback({ state: 'failed', message: msg });
      toast.error(msg);
      return;
    }
    if (profile && numericAmount > profile.simulatedBalance) {
      const msg = 'Insufficient simulated credit balance.';
      setTxFeedback({ state: 'failed', message: msg });
      toast.error(msg);
      return;
    }

    setTxFeedback({
      state: 'pending',
      message: `Submitting ${numericAmount} simulated credits on ${side}...`,
    });

    try {
      const idempotencyKey = crypto.randomUUID();
      await pulseApi.participate(market.id, {
        side,
        amount: Number(numericAmount.toFixed(2)),
        idempotencyKey,
      });
      await onParticipated();
      const confirmedMsg = `Confirmed ${formatCredits(numericAmount)} credits allocated to ${side} pool.`;
      setTxFeedback({ state: 'confirmed', message: confirmedMsg });
      toast.success(confirmedMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Participation rejected by server';
      setTxFeedback({ state: 'failed', message: msg });
      toast.error(msg);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Participate in Round</CardTitle>
          <span className="font-mono text-xs text-[#8993A8] tabular-nums">
            Fee: {(market.protocolFeeBps / 100).toFixed(1)}%
          </span>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Separate UP / DOWN Pool Selection Panels */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!isMarketOpen || submitting}
              onClick={() => {
                setSide('UP');
                setTxFeedback({ state: 'idle' });
              }}
              className={`rounded-lg border p-3.5 text-left transition-colors duration-150 cursor-pointer disabled:opacity-60 ${
                side === 'UP'
                  ? 'border-[#20C997] bg-[#20C997]/10'
                  : 'border-white/[0.08] bg-[#080B14] hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#20C997]">
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  UP
                </span>
                <span className="font-mono text-sm font-semibold text-[#F5F7FF] tabular-nums">
                  {upProbability}%
                </span>
              </div>
              <div className="mt-2 font-mono text-xs text-[#8993A8] tabular-nums">
                Pool: {formatCredits(market.upPoolTotal)}
              </div>
            </button>

            <button
              type="button"
              disabled={!isMarketOpen || submitting}
              onClick={() => {
                setSide('DOWN');
                setTxFeedback({ state: 'idle' });
              }}
              className={`rounded-lg border p-3.5 text-left transition-colors duration-150 cursor-pointer disabled:opacity-60 ${
                side === 'DOWN'
                  ? 'border-[#FF5C70] bg-[#FF5C70]/10'
                  : 'border-white/[0.08] bg-[#080B14] hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#FF5C70]">
                  <ArrowDownRight className="h-3.5 w-3.5" />
                  DOWN
                </span>
                <span className="font-mono text-sm font-semibold text-[#F5F7FF] tabular-nums">
                  {downProbability}%
                </span>
              </div>
              <div className="mt-2 font-mono text-xs text-[#8993A8] tabular-nums">
                Pool: {formatCredits(market.downPoolTotal)}
              </div>
            </button>
          </div>

          {/* Stake Amount + Percentage Quick-Picks */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="stake-amount" className="text-[#8993A8]">
                Simulated Credits
              </label>
              <span className="font-mono text-[#8993A8] tabular-nums">
                Avail: {profile ? formatCredits(profile.simulatedBalance) : 'Connect wallet'}
              </span>
            </div>
            <Input
              id="stake-amount"
              type="number"
              min={1}
              max={50000}
              step="1"
              disabled={!isMarketOpen || submitting}
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setTxFeedback({ state: 'idle' });
              }}
              className="font-mono tabular-nums"
            />
            <div className="grid grid-cols-4 gap-2">
              {profile
                ? BALANCE_PCTS.map((pct) => (
                    <button
                      key={pct.label}
                      type="button"
                      disabled={!isMarketOpen || submitting || profile.simulatedBalance < 1}
                      onClick={() => applyBalancePct(pct.factor)}
                      className="rounded-md border border-white/[0.08] bg-[#182235] py-1.5 font-mono text-xs text-[#F5F7FF] hover:bg-[#212E47] cursor-pointer disabled:opacity-50"
                    >
                      {pct.label}
                    </button>
                  ))
                : PRESET_STAKES.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={!isMarketOpen || submitting}
                      onClick={() => setAmountInput(String(preset))}
                      className="rounded-md border border-white/[0.08] bg-[#182235] py-1.5 font-mono text-xs text-[#F5F7FF] hover:bg-[#212E47] cursor-pointer disabled:opacity-50"
                    >
                      {preset}
                    </button>
                  ))}
            </div>
          </div>

          {/* Honest Metrics Breakdown (Never confuse probability, volume, and projected pool share) */}
          <div className="rounded-lg border border-white/[0.06] bg-[#080B14] p-3.5 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[#8993A8]">Implied Pool Probability ({side})</span>
              <span className="font-mono text-[#F5F7FF] tabular-nums">
                {side === 'UP' ? upProbability : downProbability}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8993A8]">Current Pool Volume</span>
              <span className="font-mono text-[#F5F7FF] tabular-nums">
                {formatCredits(totalPool)} Credits
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8993A8]">Your Existing Position</span>
              <span className="font-mono text-[#F5F7FF] tabular-nums">
                {formatCredits(activeUserTotal)} Credits
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#8993A8]">Projected Share Payout if {side} Wins</span>
              <span className="font-mono text-[#20C997] tabular-nums">
                {projection ? `${formatCredits(projection.projectedGrossPayout)} Credits` : '—'}
              </span>
            </div>
            <p className="pt-1.5 border-t border-white/[0.06] text-[11px] text-[#8993A8] leading-normal">
              Uses simulated credits only. Payouts depend on final pool totals at lock time and are not fixed odds or guaranteed returns.
            </p>
          </div>

          {/* Explicit Pending / Confirmed / Failed Feedback */}
          {txFeedback.state !== 'idle' && (
            <div
              role="status"
              className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                txFeedback.state === 'pending'
                  ? 'border-[#8B7CFF]/35 bg-[#8B7CFF]/10 text-[#F5F7FF]'
                  : txFeedback.state === 'confirmed'
                    ? 'border-[#20C997]/35 bg-[#20C997]/10 text-[#20C997]'
                    : 'border-[#FF5C70]/35 bg-[#FF5C70]/10 text-[#FF5C70]'
              }`}
            >
              {txFeedback.state === 'pending' && (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#8B7CFF]" />
              )}
              {txFeedback.state === 'confirmed' && (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#20C997]" />
              )}
              {txFeedback.state === 'failed' && (
                <AlertCircle className="h-4 w-4 shrink-0 text-[#FF5C70]" />
              )}
              <span className="leading-relaxed">{txFeedback.message}</span>
            </div>
          )}

          {!isMarketOpen ? (
            <Button type="button" variant="secondary" className="w-full" disabled>
              <Lock className="h-4 w-4" />
              Participation Closed ({market.status})
            </Button>
          ) : !session ? (
            <Button
              type="button"
              className="w-full"
              onClick={() => setAuthModalOpen(true)}
            >
              <Wallet className="h-4 w-4" />
              Connect Wallet to Participate
            </Button>
          ) : (
            <Button
              type="submit"
              variant={side === 'UP' ? 'success' : 'danger'}
              className="w-full font-semibold"
              disabled={submitting}
            >
              {submitting ? 'Submitting Prediction...' : `Submit ${side} Prediction`}
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
