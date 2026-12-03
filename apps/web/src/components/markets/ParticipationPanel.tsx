import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Lock, Wallet } from 'lucide-react';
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
  const [submitting, setSubmitting] = useState(false);

  const numericAmount = Number(amountInput);
  const isMarketOpen = market.status === 'OPEN' && serverNow < market.closesAt;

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) {
      setAuthModalOpen(true);
      return;
    }
    if (!isMarketOpen) {
      toast.error(`Market is ${market.status} and no longer accepts participation`);
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      toast.error('Enter a valid amount of at least 1 credit');
      return;
    }
    if (profile && numericAmount > profile.simulatedBalance) {
      toast.error('Insufficient simulated balance');
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = crypto.randomUUID();
      await pulseApi.participate(market.id, {
        side,
        amount: Number(numericAmount.toFixed(2)),
        idempotencyKey,
      });
      toast.success(`Participated ${numericAmount} credits on ${side}`);
      await onParticipated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Participation rejected');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Participate in Round</CardTitle>
          <span className="font-mono text-xs text-[#8993A8] tabular-nums">
            Fee: {(market.protocolFeeBps / 100).toFixed(1)}%
          </span>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* UP / DOWN Outcome Cards */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!isMarketOpen}
              onClick={() => setSide('UP')}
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
              disabled={!isMarketOpen}
              onClick={() => setSide('DOWN')}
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

          {/* Stake Amount */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="stake-amount" className="text-[#8993A8]">
                Simulated Credits
              </label>
              <span className="font-mono text-[#8993A8] tabular-nums">
                Available: {profile ? formatCredits(profile.simulatedBalance) : 'Connect wallet'}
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
              onChange={(e) => setAmountInput(e.target.value)}
              className="font-mono tabular-nums"
            />
            <div className="grid grid-cols-4 gap-2">
              {PRESET_STAKES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={!isMarketOpen}
                  onClick={() => setAmountInput(String(preset))}
                  className="rounded-md border border-white/[0.08] bg-[#182235] py-1.5 font-mono text-xs text-[#F5F7FF] hover:bg-[#212E47] cursor-pointer disabled:opacity-50"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Clear Metrics Breakdown (No misleading fixed odds) */}
          <div className="rounded-lg border border-white/[0.06] bg-[#080B14] p-3.5 space-y-2 text-xs">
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
              <span className="text-[#8993A8]">Est. Pool Share if {side} Wins</span>
              <span className="font-mono text-[#20C997] tabular-nums">
                {projection ? `${formatCredits(projection.projectedGrossPayout)} Credits` : '—'}
              </span>
            </div>
            <p className="pt-1 border-t border-white/[0.06] text-[11px] text-[#8993A8] leading-normal">
              Payouts are proportional to final pool shares at market close and are not fixed or guaranteed.
            </p>
          </div>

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
              {submitting ? 'Submitting...' : `Submit ${side} Prediction`}
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
