import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LayoutGrid, List, Search } from 'lucide-react';
import { calculateImpliedProbabilities } from '@pulse/shared';
import { AssetIcon } from '@/components/ui/AssetIcon';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { CreateMarketDialog } from '@/components/markets/CreateMarketDialog';
import { MarketCard } from '@/components/markets/MarketCard';
import { usePulse } from '@/contexts/PulseContext';
import { formatCountdown, formatCredits, formatPrice } from '@/lib/utils';

const ASSETS = ['ALL', 'SOL', 'BTC', 'ETH', 'JUP', 'EVENT'] as const;
const DURATIONS = ['ALL', '5m', '15m', '1h', '24h', '7d', 'Event'] as const;
const STATUSES = ['ALL', 'OPEN', 'LOCKED', 'RESOLVING', 'RESOLVED', 'REFUNDED'] as const;
const SORTS = [
  { value: 'TRENDING', label: 'Trending' },
  { value: 'VOLUME', label: 'Highest Volume' },
  { value: 'CLOSING_SOON', label: 'Closing Soon' },
  { value: 'NEWEST', label: 'Newly Created' },
] as const;

export function MarketsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { markets, prices, loading, error, refreshAll, serverNow, profile } = usePulse();

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [asset, setAsset] = useState(searchParams.get('asset') || 'ALL');
  const [duration, setDuration] = useState(searchParams.get('duration') || 'ALL');
  const [status, setStatus] = useState(searchParams.get('status') || 'ALL');
  const [sort, setSort] = useState(searchParams.get('sort') || 'TRENDING');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>(
    profile?.preferences.compactMode ? 'table' : 'grid',
  );

  useEffect(() => {
    if (profile?.preferences.compactMode !== undefined) {
      setViewMode(profile.preferences.compactMode ? 'table' : 'grid');
    }
  }, [profile?.preferences.compactMode]);

  const updateFilter = (key: string, val: string, setter: (v: string) => void) => {
    setter(val);
    const next = new URLSearchParams(searchParams);
    if (val === 'ALL' || !val) next.delete(key);
    else next.set(key, val);
    setSearchParams(next, { replace: true });
  };

  const filtered = useMemo(() => {
    let list = [...markets];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (m) =>
          m.question.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          m.assetSymbol.toLowerCase().includes(q),
      );
    }
    if (asset !== 'ALL') list = list.filter((m) => m.assetSymbol === asset);
    if (duration !== 'ALL') list = list.filter((m) => m.durationLabel === duration);
    if (status !== 'ALL') list = list.filter((m) => m.status === status);

    switch (sort) {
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
  }, [markets, search, asset, duration, status, sort]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-6 pulse-page-enter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F7FF]">
            Markets Screener
          </h1>
          <p className="text-sm text-[#8993A8]">
            Filter live Pyth crypto price rounds, event-based binary markets, and resolved settlements.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div
            className="inline-flex items-center gap-1 rounded-lg bg-[#182235] p-1 border border-white/[0.06]"
            role="group"
            aria-label="View layout"
          >
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-[#111827] text-[#F5F7FF]'
                  : 'text-[#8993A8] hover:text-[#F5F7FF]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Compact table view"
              className={`rounded-md p-1.5 transition-colors cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-[#111827] text-[#F5F7FF]'
                  : 'text-[#8993A8] hover:text-[#F5F7FF]'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
          <CreateMarketDialog />
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8993A8]" />
            <Input
              value={search}
              onChange={(e) => updateFilter('search', e.target.value, setSearch)}
              placeholder="Search question, asset, or resolution rule..."
              className="pl-9"
            />
          </div>

          <div className="md:col-span-4 flex items-center gap-1 rounded-lg bg-[#182235] p-1 border border-white/[0.06] overflow-x-auto">
            {ASSETS.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => updateFilter('asset', a, setAsset)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  asset === a
                    ? 'bg-[#111827] text-[#F5F7FF]'
                    : 'text-[#8993A8] hover:text-[#F5F7FF]'
                }`}
              >
                {a}
              </button>
            ))}
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Sort markets"
              value={sort}
              onChange={(e) => updateFilter('sort', e.target.value, setSort)}
              className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#080B14] px-3 text-sm text-[#F5F7FF]"
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  Sort: {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#8993A8] mr-1">Duration:</span>
            {DURATIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => updateFilter('duration', d, setDuration)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  duration === d
                    ? 'bg-[#8B7CFF] text-[#080B14]'
                    : 'bg-[#080B14] text-[#8993A8] hover:text-[#F5F7FF] border border-white/[0.06]'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#8993A8] mr-1">Status:</span>
            {STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => updateFilter('status', st, setStatus)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  status === st
                    ? 'bg-[#182235] text-[#F5F7FF] border border-[#8B7CFF]/50'
                    : 'bg-[#080B14] text-[#8993A8] hover:text-[#F5F7FF] border border-white/[0.06]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {error && (
        <Card className="p-6 border-[#FF5C70]/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <p className="text-sm text-[#FF5C70]">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void refreshAll()}>
            Retry Load
          </Button>
        </Card>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <p className="text-sm text-[#8993A8]">
            No prediction markets match your selected filters.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch('');
              setAsset('ALL');
              setDuration('ALL');
              setStatus('ALL');
              setSort('TRENDING');
              setSearchParams({}, { replace: true });
            }}
          >
            Clear All Filters
          </Button>
        </Card>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((m) => (
            <MarketCard
              key={m.id}
              market={m}
              livePrice={m.assetSymbol !== 'EVENT' ? prices[m.assetSymbol] : undefined}
              serverNow={serverNow}
            />
          ))}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-[#8993A8]">
                  <th className="py-3.5 px-4 font-medium">Market</th>
                  <th className="py-3.5 px-3 font-medium">Status</th>
                  <th className="py-3.5 px-3 font-medium text-right">Reference</th>
                  <th className="py-3.5 px-3 font-medium text-right">Spot / Close</th>
                  <th className="py-3.5 px-3 font-medium text-right">UP / DOWN</th>
                  <th className="py-3.5 px-3 font-medium text-right">Volume</th>
                  <th className="py-3.5 px-4 font-medium text-right">Timer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filtered.map((m) => {
                  const tick = m.assetSymbol !== 'EVENT' ? prices[m.assetSymbol] : undefined;
                  const { upProbability, downProbability, totalPool } =
                    calculateImpliedProbabilities(m.upPoolTotal, m.downPoolTotal);
                  return (
                    <tr key={m.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4">
                        <Link
                          to={`/markets/${m.id}`}
                          className="flex items-center gap-2.5 text-[#F5F7FF] hover:text-[#8B7CFF]"
                        >
                          <AssetIcon asset={m.assetSymbol} size="sm" />
                          <div className="min-w-0">
                            <div className="font-medium truncate max-w-md">{m.question}</div>
                            <div className="text-[11px] text-[#8993A8]">
                              {m.assetSymbol} · {m.durationLabel} ·{' '}
                              {m.dataOrigin === 'SEEDED_DEMO' ? 'Demo' : 'Live'}
                            </div>
                          </div>
                        </Link>
                      </td>
                      <td className="py-3 px-3 font-mono text-[#F5F7FF]">{m.status}</td>
                      <td className="py-3 px-3 font-mono text-right tabular-nums text-[#8993A8]">
                        {m.assetSymbol === 'EVENT'
                          ? 'Binary'
                          : formatPrice(m.openPrice, m.assetSymbol)}
                      </td>
                      <td className="py-3 px-3 font-mono text-right tabular-nums text-[#F5F7FF]">
                        {m.status === 'RESOLVED' && m.closePrice !== null
                          ? formatPrice(m.closePrice, m.assetSymbol)
                          : tick
                            ? formatPrice(tick.price, m.assetSymbol)
                            : 'Pool'}
                      </td>
                      <td className="py-3 px-3 font-mono text-right tabular-nums whitespace-nowrap">
                        <span className="text-[#20C997]">{upProbability}%</span>
                        <span className="text-[#8993A8] mx-1">/</span>
                        <span className="text-[#FF5C70]">{downProbability}%</span>
                      </td>
                      <td className="py-3 px-3 font-mono text-right tabular-nums text-[#F5F7FF]">
                        {formatCredits(totalPool)} Cr
                      </td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums text-[#8993A8] whitespace-nowrap">
                        {m.status === 'OPEN'
                          ? formatCountdown(m.closesAt, serverNow)
                          : m.outcome ?? m.status}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
