import { useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { AssetSymbol, MarketCategory, MarketType } from '@pulse/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { usePulse } from '@/contexts/PulseContext';
import { pulseApi } from '@/lib/api';

const DURATION_OPTIONS = [
  { label: '5 minutes', seconds: 300 },
  { label: '15 minutes', seconds: 900 },
  { label: '1 hour', seconds: 3600 },
  { label: '24 hours', seconds: 86400 },
];

export function CreateMarketDialog({ onCreated }: { onCreated?: () => void }) {
  const { session, prices, setAuthModalOpen, refreshAll } = usePulse();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [assetSymbol, setAssetSymbol] = useState<AssetSymbol>('SOL');
  const [category, setCategory] = useState<MarketCategory>('CRYPTO_PRICE');
  const [durationSeconds, setDurationSeconds] = useState(300);
  const [question, setQuestion] = useState('');
  const [description, setDescription] = useState('');
  const [methodology, setMethodology] = useState(
    'Resolves UP if verified Pyth Network spot price at close timestamp exceeds opening reference price within a 30s freshness window; DOWN if lower; exact tie refunds principal.',
  );

  const spot = assetSymbol !== 'EVENT' ? prices[assetSymbol] : undefined;

  const handleAssetChange = (next: AssetSymbol) => {
    setAssetSymbol(next);
    if (next === 'EVENT') {
      setCategory('EVENT_BINARY');
      setMethodology(
        'Resolves UP (Yes) if the specified verifiable milestone is confirmed by official protocol telemetry before close; otherwise DOWN (No).',
      );
    } else {
      setCategory('CRYPTO_PRICE');
      setMethodology(
        `Resolves UP if verified Pyth ${next}/USD spot price at close exceeds opening reference price; DOWN if below.`,
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) {
      setOpen(false);
      setAuthModalOpen(true);
      return;
    }

    const marketType: MarketType = assetSymbol === 'EVENT' ? 'BINARY_EVENT' : 'UP_DOWN';
    setSubmitting(true);
    try {
      await pulseApi.createMarket({
        question: question.trim(),
        description: description.trim(),
        category,
        marketType,
        assetSymbol,
        durationSeconds,
        resolutionMethodology: methodology.trim(),
      });
      toast.success('Market created and opened');
      setQuestion('');
      setDescription('');
      setOpen(false);
      await refreshAll();
      onCreated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create market');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          <Plus className="h-4 w-4" />
          New Market
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Launch Prediction Market</DialogTitle>
          <DialogDescription>
            Every market requires an unambiguous question, verifiable resolution source, and deterministic close timestamp.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs text-[#8993A8]">Underlying Asset / Type</label>
              <select
                value={assetSymbol}
                onChange={(e) => handleAssetChange(e.target.value as AssetSymbol)}
                className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#080B14] px-3 text-sm text-[#F5F7FF]"
              >
                <option value="SOL">SOL/USD (Pyth)</option>
                <option value="BTC">BTC/USD (Pyth)</option>
                <option value="ETH">ETH/USD (Pyth)</option>
                <option value="JUP">JUP/USD (Pyth)</option>
                <option value="EVENT">Event Binary Market</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-[#8993A8]">Round Duration</label>
              <select
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(Number(e.target.value))}
                className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#080B14] px-3 text-sm text-[#F5F7FF]"
              >
                {DURATION_OPTIONS.map((d) => (
                  <option key={d.seconds} value={d.seconds}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {spot && (
            <div className="rounded-lg border border-white/[0.06] bg-[#080B14] px-3 py-2 text-xs flex items-center justify-between">
              <span className="text-[#8993A8]">Opening Reference (Live Pyth Spot)</span>
              <span className="font-mono text-[#F5F7FF] tabular-nums">
                ${spot.price.toFixed(assetSymbol === 'JUP' ? 4 : 2)}
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="mkt-question" className="text-xs text-[#8993A8]">
              Market Question
            </label>
            <Input
              id="mkt-question"
              required
              minLength={10}
              placeholder={
                assetSymbol === 'EVENT'
                  ? 'Will Solana Validator Client Upgrade v2.1 reach 60% stake?'
                  : `Will ${assetSymbol}/USD close above opening reference?`
              }
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mkt-desc" className="text-xs text-[#8993A8]">
              Context &amp; Rules Summary
            </label>
            <Input
              id="mkt-desc"
              required
              minLength={10}
              placeholder="Time-bound prediction round backed by Pyth Network oracle verification."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mkt-method" className="text-xs text-[#8993A8]">
              Resolution Methodology
            </label>
            <textarea
              id="mkt-method"
              required
              minLength={10}
              rows={3}
              value={methodology}
              onChange={(e) => setMethodology(e.target.value)}
              className="w-full rounded-lg border border-white/[0.1] bg-[#080B14] px-3 py-2 text-xs text-[#F5F7FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7CFF]"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Opening Market...' : 'Publish Market'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
