import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Compass, Globe, Search, TrendingUp } from 'lucide-react';
import { AssetIcon } from '@/components/ui/AssetIcon';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { CreateMarketDialog } from '@/components/markets/CreateMarketDialog';
import { MarketCard } from '@/components/markets/MarketCard';
import { usePulse } from '@/contexts/PulseContext';
import { formatCredits, formatPrice } from '@/lib/utils';

const CATEGORY_CARDS = [
  {
    key: 'CRYPTO_PRICE',
    title: 'Crypto Price Rounds',
    description: 'Time-bound UP/DOWN markets settled against Pyth Hermes v2 spot feeds.',
    to: '/markets?asset=SOL',
    accent: 'text-[#8B7CFF]',
  },
  {
    key: 'EVENT_BINARY',
    title: 'Solana Ecosystem Events',
    description: 'Deterministic milestone and validator upgrade binary markets.',
    to: '/markets?asset=EVENT',
    accent: 'text-[#20C997]',
  },
  {
    key: 'SHORT_DURATION',
    title: '5m & 15m Fast Rounds',
    description: 'High-cadence prediction intervals with automated rollovers.',
    to: '/markets?duration=5m&status=OPEN',
    accent: 'text-[#F5F7FF]',
  },
  {
    key: 'RESOLVED',
    title: 'Historical Settlements',
    description: 'Inspect verifiable opening/closing snapshots and pool payouts.',
    to: '/markets?status=RESOLVED',
    accent: 'text-[#8993A8]',
  },
] as const;

export function DiscoverPage() {
  const { markets, prices, loading, error, refreshAll, serverNow } = usePulse();
  const [search, setSearch] = useState('');

  const filteredMarkets = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return markets;
    return markets.filter(
      (m) =>
        m.question.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.assetSymbol.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q),
    );
  }, [markets, search]);

  const closingSoon = useMemo(
    () =>
      filteredMarkets
        .filter((m) => m.status === 'OPEN' && m.closesAt > serverNow)
        .sort((a, b) => a.closesAt - b.closesAt)
        .slice(0, 3),
    [filteredMarkets, serverNow],
  );

  const cryptoRounds = useMemo(
    () =>
      filteredMarkets
        .filter((m) => m.category === 'CRYPTO_PRICE' && m.status === 'OPEN')
        .sort((a, b) => b.upPoolTotal + b.downPoolTotal - (a.upPoolTotal + a.downPoolTotal))
        .slice(0, 6),
    [filteredMarkets],
  );

  const eventRounds = useMemo(
    () =>
      filteredMarkets
        .filter((m) => m.category !== 'CRYPTO_PRICE')
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 3),
    [filteredMarkets],
  );

  const recentlySettled = useMemo(
    () =>
      filteredMarkets
        .filter((m) => m.status === 'RESOLVED' || m.status === 'REFUNDED')
        .sort((a, b) => (b.resolvedAt ?? b.closesAt) - (a.resolvedAt ?? a.closesAt))
        .slice(0, 3),
    [filteredMarkets],
  );

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-8 pulse-page-enter">
      {/* Header & Search */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs text-[#8B7CFF]">
            <Compass className="h-3.5 w-3.5" />
            <span>Curated Market Discovery</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F7FF]">
            Discover Prediction Markets
          </h1>
          <p className="text-sm text-[#8993A8] max-w-2xl">
            Browse upcoming expiries, active Pyth crypto price rounds, Solana ecosystem milestones, and auditable historical resolutions.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8993A8]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter discovery by asset or topic..."
              className="pl-9"
            />
          </div>
          <CreateMarketDialog />
        </div>
      </div>

      {/* Category Navigation Tiles */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {CATEGORY_CARDS.map((cat) => (
          <Link
            key={cat.key}
            to={cat.to}
            className="group rounded-xl border border-white/[0.08] bg-[#111827] p-5 transition-colors hover:border-[#8B7CFF]/40 flex flex-col justify-between gap-4"
          >
            <div className="space-y-1.5">
              <h2 className={`font-display text-base font-semibold ${cat.accent}`}>
                {cat.title}
              </h2>
              <p className="text-xs text-[#8993A8] leading-relaxed">{cat.description}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F5F7FF] group-hover:text-[#8B7CFF]">
              Open Category
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </section>

      {error && (
        <Card className="p-6 border-[#FF5C70]/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="text-sm text-[#FF5C70]">{error}</div>
          <Button variant="outline" size="sm" onClick={() => void refreshAll()}>
            Retry Connection
          </Button>
        </Card>
      )}

      {/* Oracle Spot Watchlist Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(['SOL', 'BTC', 'ETH', 'JUP'] as const).map((sym) => {
          const tick = prices[sym];
          const delta = tick?.changePct ?? 0;
          return (
            <Link
              key={sym}
              to={`/markets?asset=${sym}`}
              className="rounded-xl border border-white/[0.08] bg-[#111827] px-4 py-3 flex items-center justify-between gap-3 hover:border-white/20 transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <AssetIcon asset={sym} size="md" />
                <div>
                  <div className="text-xs font-semibold text-[#F5F7FF]">{sym}/USD</div>
                  <div className="text-[11px] text-[#8993A8]">
                    {tick?.isStale ? 'Stale Baseline' : 'Pyth Live'}
                  </div>
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-sm font-semibold text-[#F5F7FF]">
                  {tick ? formatPrice(tick.price, sym) : '—'}
                </div>
                <div
                  className={`text-[11px] ${
                    delta >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'
                  }`}
                >
                  {delta >= 0 ? '+' : ''}
                  {delta.toFixed(2)}%
                </div>
              </div>
            </Link>
          );
        })}
      </section>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-64 rounded-xl" />
          ))}
        </div>
      ) : filteredMarkets.length === 0 ? (
        <Card className="p-10 text-center space-y-3">
          <p className="text-sm text-[#8993A8]">
            No markets match &ldquo;{search}&rdquo;.
          </p>
          <Button variant="outline" size="sm" onClick={() => setSearch('')}>
            Clear Search
          </Button>
        </Card>
      ) : (
        <div className="space-y-8">
          {/* Closing Soon */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#8B7CFF]" />
                <h2 className="font-display text-lg font-semibold text-[#F5F7FF]">
                  Closing Soon
                </h2>
              </div>
              <Link
                to="/markets?sort=CLOSING_SOON&status=OPEN"
                className="text-xs text-[#8B7CFF] hover:underline"
              >
                View all open expiries →
              </Link>
            </div>
            {closingSoon.length === 0 ? (
              <Card className="p-6 text-sm text-[#8993A8]">
                No open rounds are closing soon matching your search.
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {closingSoon.map((m) => (
                  <MarketCard
                    key={m.id}
                    market={m}
                    livePrice={m.assetSymbol !== 'EVENT' ? prices[m.assetSymbol] : undefined}
                    serverNow={serverNow}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Active Crypto Price Rounds */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-[#20C997]" />
                <h2 className="font-display text-lg font-semibold text-[#F5F7FF]">
                  Crypto Price Rounds
                </h2>
              </div>
              <Link to="/markets?status=OPEN" className="text-xs text-[#8B7CFF] hover:underline">
                Full screener →
              </Link>
            </div>
            {cryptoRounds.length === 0 ? (
              <Card className="p-6 text-sm text-[#8993A8]">
                No open crypto price markets match your filter.
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {cryptoRounds.map((m) => (
                  <MarketCard
                    key={m.id}
                    market={m}
                    livePrice={m.assetSymbol !== 'EVENT' ? prices[m.assetSymbol] : undefined}
                    serverNow={serverNow}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Events & Macro + Recently Settled Split */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <section className="xl:col-span-7 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-[#8B7CFF]" />
                  <h2 className="font-display text-lg font-semibold text-[#F5F7FF]">
                    Events &amp; Macro Binary Markets
                  </h2>
                </div>
                <Link to="/markets?asset=EVENT" className="text-xs text-[#8B7CFF] hover:underline">
                  All events →
                </Link>
              </div>
              {eventRounds.length === 0 ? (
                <Card className="p-6 text-sm text-[#8993A8]">
                  No event markets match your search.
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {eventRounds.map((m) => (
                    <MarketCard key={m.id} market={m} serverNow={serverNow} />
                  ))}
                </div>
              )}
            </section>

            <section className="xl:col-span-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-[#F5F7FF]">
                  Recently Settled
                </h2>
                <Link to="/markets?status=RESOLVED" className="text-xs text-[#8B7CFF] hover:underline">
                  Audit archive →
                </Link>
              </div>
              <Card className="divide-y divide-white/[0.06]">
                {recentlySettled.length === 0 ? (
                  <div className="p-6 text-sm text-[#8993A8]">No settled markets match.</div>
                ) : (
                  recentlySettled.map((m) => (
                    <Link
                      key={m.id}
                      to={`/markets/${m.id}`}
                      className="flex items-center justify-between gap-4 p-4 hover:bg-white/[0.02] transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <AssetIcon asset={m.assetSymbol} size="sm" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#F5F7FF] truncate">
                            {m.question}
                          </div>
                          <div className="text-xs text-[#8993A8]">
                            {m.assetSymbol} · {m.durationLabel} · Pool{' '}
                            <span className="font-mono tabular-nums">
                              {formatCredits(m.upPoolTotal + m.downPoolTotal)} Cr
                            </span>
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-xs font-semibold ${
                          m.outcome === 'UP'
                            ? 'text-[#20C997]'
                            : m.outcome === 'DOWN'
                              ? 'text-[#FF5C70]'
                              : 'text-[#8993A8]'
                        }`}
                      >
                        {m.outcome ?? m.status}
                      </span>
                    </Link>
                  ))
                )}
              </Card>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
