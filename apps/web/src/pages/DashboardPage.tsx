import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CandlestickChart, Compass, Search, Wallet } from 'lucide-react';
import {
  calculateImpliedProbabilities,
  PYTH_FEED_LIST,
  type AssetSymbol,
  type MarketCategory,
} from '@pulse/shared';
import { AssetIcon } from '@/components/ui/AssetIcon';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { TradingTerminalChart } from '@/components/charts/TradingTerminalChart';
import { MarketCard } from '@/components/markets/MarketCard';
import { CreateMarketDialog } from '@/components/markets/CreateMarketDialog';
import { usePulse } from '@/contexts/PulseContext';
import {
  formatCountdown,
  formatCredits,
  formatPrice,
  shortenAddress,
} from '@/lib/utils';

export function DashboardPage() {
  const {
    markets,
    prices,
    stats,
    loading,
    error,
    wsState,
    serverNow,
    session,
    profile,
    positions,
    setAuthModalOpen,
    refreshAll,
  } = usePulse();

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'ALL' | MarketCategory>('ALL');
  const [terminalAsset, setTerminalAsset] = useState<Exclude<AssetSymbol, 'EVENT'>>('SOL');

  const compact = Boolean(profile?.preferences.compactMode);
  const activeUserPositions = useMemo(
    () => positions.filter((p) => p.status === 'ACTIVE'),
    [positions],
  );

  const openMarkets = useMemo(
    () => markets.filter((m) => m.status === 'OPEN'),
    [markets],
  );

  const featuredMarket = useMemo(() => {
    return (
      openMarkets.find((m) => m.assetSymbol === 'SOL') ??
      openMarkets[0] ??
      markets[0] ??
      null
    );
  }, [openMarkets, markets]);

  const terminalMarket = useMemo(() => {
    return (
      openMarkets.find((m) => m.assetSymbol === terminalAsset) ??
      markets.find((m) => m.assetSymbol === terminalAsset) ??
      featuredMarket
    );
  }, [openMarkets, markets, terminalAsset, featuredMarket]);

  const filteredTrending = useMemo(() => {
    return markets
      .filter((m) => m.status === 'OPEN' || m.status === 'LOCKED')
      .filter((m) => (category === 'ALL' ? true : m.category === category))
      .filter((m) =>
        search.trim()
          ? m.question.toLowerCase().includes(search.toLowerCase()) ||
            m.assetSymbol.toLowerCase().includes(search.toLowerCase())
          : true,
      )
      .slice(0, 6);
  }, [markets, category, search]);

  const recentlyResolved = useMemo(() => {
    return markets
      .filter((m) => m.status === 'RESOLVED' || m.status === 'REFUNDED')
      .sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0))
      .slice(0, 5);
  }, [markets]);

  if (error) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-8">
        <Card className="p-8 text-center space-y-4">
          <p className="text-sm text-[#FF5C70]">{error}</p>
          <Button onClick={() => void refreshAll()}>Retry Connection</Button>
        </Card>
      </div>
    );
  }

  const featuredProbs = featuredMarket
    ? calculateImpliedProbabilities(featuredMarket.upPoolTotal, featuredMarket.downPoolTotal)
    : null;

  return (
    <div className="pulse-page-enter mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-8">
      {/* Personalized Welcome Header & Quick Actions */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#8993A8]">
            <span>Solana Devnet</span>
            <span aria-hidden="true">·</span>
            <span>Simulated Credit Markets</span>
            <span aria-hidden="true">·</span>
            <span className={wsState === 'connected' ? 'text-[#20C997]' : 'text-[#FF5C70]'}>
              {wsState === 'connected' ? 'WebSocket Connected' : 'Stream Reconnecting'}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F7FF]">
            {session
              ? `Welcome back, ${shortenAddress(session.walletAddress, 4)}`
              : 'Pulse Prediction Terminal'}
          </h1>
          <p className="text-sm text-[#8993A8]">
            {session && profile
              ? `${formatCredits(profile.simulatedBalance)} simulated credits available · ${activeUserPositions.length} active positions`
              : 'Connect a Solana wallet or ephemeral Devnet signer to participate with simulated credits.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {!session && (
            <Button size="sm" onClick={() => setAuthModalOpen(true)}>
              <Wallet className="h-4 w-4" />
              Connect Wallet
            </Button>
          )}
          <Button asChild variant="secondary" size="sm">
            <Link to={`/terminal/${terminalAsset}`}>
              <CandlestickChart className="h-4 w-4" />
              Trading Terminal
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/discover">
              <Compass className="h-4 w-4" />
              Discover Feed
            </Link>
          </Button>
          <CreateMarketDialog />
        </div>
      </section>

      {/* Platform Telemetry Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Total Simulated Volume</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#F5F7FF] tabular-nums">
            {stats ? `${formatCredits(stats.totalVolume)}` : '—'}
          </div>
          <span className="text-xs text-[#8993A8]">Credits across all pools</span>
        </Card>
        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Active Markets</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#20C997] tabular-nums">
            {stats ? stats.activeMarketsCount : '—'}
          </div>
          <span className="text-xs text-[#8993A8]">Open &amp; settling rounds</span>
        </Card>
        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Resolved Markets</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#F5F7FF] tabular-nums">
            {stats ? stats.resolvedMarketsCount : '—'}
          </div>
          <span className="text-xs text-[#8993A8]">Deterministic settlements</span>
        </Card>
        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Total Participations</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#8B7CFF] tabular-nums">
            {stats ? stats.totalParticipants : '—'}
          </div>
          <span className="text-xs text-[#8993A8]">Protocol entries recorded</span>
        </Card>
      </section>

      {/* Live TradingView Lightweight Charts Terminal */}
      {terminalMarket && terminalMarket.assetSymbol !== 'EVENT' && (
        <section className="rounded-xl border border-white/[0.08] bg-[#111827] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs text-[#8993A8]">
                <CandlestickChart className="h-3.5 w-3.5 text-[#8B7CFF]" />
                <span>Live Market Chart</span>
                <span aria-hidden="true">·</span>
                <span>{terminalMarket.question}</span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-semibold text-[#F5F7FF]">
                {terminalAsset}/USDT Trading Terminal
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center gap-1 rounded-lg bg-[#080B14] p-1 border border-white/[0.06]"
                role="group"
                aria-label="Terminal asset pair"
              >
                {PYTH_FEED_LIST.map((feed) => (
                  <button
                    key={feed.symbol}
                    type="button"
                    onClick={() => setTerminalAsset(feed.symbol)}
                    className={`rounded-md px-2.5 py-1 text-xs font-mono font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      terminalAsset === feed.symbol
                        ? 'bg-[#182235] text-[#F5F7FF]'
                        : 'text-[#8993A8] hover:text-[#F5F7FF]'
                    }`}
                  >
                    {feed.symbol}
                  </button>
                ))}
              </div>

              <Button asChild variant="outline" size="sm">
                <Link to={`/markets/${terminalMarket.id}`}>
                  Trade Round
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </div>

          <TradingTerminalChart
            market={terminalMarket}
            liveOraclePrice={prices[terminalAsset] ?? null}
            wsConnected={wsState === 'connected'}
          />
        </section>
      )}

      {/* Featured Market + Popular Crypto Assets */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Featured Market Spotlight */}
        <div className="lg:col-span-7 flex">
          {loading || !featuredMarket || !featuredProbs ? (
            <Skeleton className="w-full min-h-[290px] rounded-xl" />
          ) : (
            <div className="w-full flex flex-col justify-between rounded-xl border border-[#8B7CFF]/35 bg-[#111827] p-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5">
                    <AssetIcon asset={featuredMarket.assetSymbol} size="sm" />
                    <span className="text-[#8B7CFF] font-semibold">
                      Featured · {featuredMarket.assetSymbol} · {featuredMarket.durationLabel}
                    </span>
                    {featuredMarket.dataOrigin === 'SEEDED_DEMO' && (
                      <span className="text-[#8993A8]">· Seeded Demo</span>
                    )}
                  </div>
                  <span className="font-mono text-[#F5F7FF] tabular-nums">
                    {featuredMarket.status === 'OPEN'
                      ? formatCountdown(featuredMarket.closesAt, serverNow)
                      : featuredMarket.status}
                  </span>
                </div>

                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F5F7FF] leading-snug">
                  {featuredMarket.question}
                </h2>
                <p className="text-sm text-[#8993A8]">{featuredMarket.description}</p>

                <div className="grid grid-cols-3 gap-3 pt-1">
                  <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                    <span className="text-xs text-[#8993A8] block">Reference</span>
                    <span className="font-mono text-base font-semibold text-[#F5F7FF] tabular-nums">
                      {formatPrice(featuredMarket.openPrice, featuredMarket.assetSymbol)}
                    </span>
                  </div>
                  <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                    <span className="text-xs text-[#8993A8] block">Oracle Spot</span>
                    <span className="font-mono text-base font-semibold text-[#20C997] tabular-nums">
                      {featuredMarket.assetSymbol !== 'EVENT' && prices[featuredMarket.assetSymbol]
                        ? formatPrice(
                            prices[featuredMarket.assetSymbol].price,
                            featuredMarket.assetSymbol,
                          )
                        : 'Event'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                    <span className="text-xs text-[#8993A8] block">Pool Volume</span>
                    <span className="font-mono text-base font-semibold text-[#F5F7FF] tabular-nums">
                      {formatCredits(featuredProbs.totalPool)}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-mono tabular-nums">
                    <span className="text-[#20C997]">UP {featuredProbs.upProbability}%</span>
                    <span className="text-[#FF5C70]">DOWN {featuredProbs.downProbability}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#182235] flex">
                    <div
                      className="h-full bg-[#20C997]"
                      style={{ width: `${featuredProbs.upProbability}%` }}
                    />
                    <div
                      className="h-full bg-[#FF5C70]"
                      style={{ width: `${featuredProbs.downProbability}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between gap-4 pt-4 border-t border-white/[0.06]">
                <span className="text-xs text-[#8993A8]">
                  {featuredMarket.resolutionSource}
                </span>
                <Button asChild>
                  <Link to={`/markets/${featuredMarket.id}`}>
                    Open Terminal
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Popular Cryptocurrency Markets */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111827] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F5F7FF]">
                Popular Crypto Markets
              </h2>
              <p className="text-xs text-[#8993A8]">
                Pyth Network price feeds &amp; baseline status
              </p>
            </div>
            <Link to="/markets" className="text-xs text-[#8B7CFF] hover:underline">
              All feeds
            </Link>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {PYTH_FEED_LIST.map((feed) => {
              const tick = prices[feed.symbol];
              const pct = tick?.changePct ?? 0;
              return (
                <Link
                  key={feed.symbol}
                  to={`/terminal/${feed.symbol}`}
                  className="flex items-center justify-between py-3 px-2 -mx-2 rounded-lg hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <AssetIcon asset={feed.symbol} size="md" />
                    <div>
                      <div className="text-sm font-semibold text-[#F5F7FF]">{feed.pair}</div>
                      <div className="text-xs text-[#8993A8]">
                        {tick?.source === 'PYTH_HERMES' && !tick.isStale
                          ? 'Pyth Hermes Live'
                          : 'Stale Demo Baseline'}
                      </div>
                    </div>
                  </div>

                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-semibold text-[#F5F7FF]">
                      {tick ? formatPrice(tick.price, feed.symbol) : '—'}
                    </div>
                    <div
                      className={`text-xs ${
                        pct >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'
                      }`}
                    >
                      {pct >= 0 ? '+' : ''}
                      {pct.toFixed(2)}%
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Trending Markets & Category Navigation */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#F5F7FF]">
              Trending Prediction Markets
            </h2>
            <p className="text-sm text-[#8993A8]">
              Navigate by category or search active prediction rounds.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-[#182235] p-1 border border-white/[0.06]">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'CRYPTO_PRICE', label: 'Crypto Price' },
                  { id: 'EVENT_BINARY', label: 'Events' },
                  { id: 'MACRO', label: 'Macro' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategory(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    category === tab.id
                      ? 'bg-[#111827] text-[#F5F7FF]'
                      : 'text-[#8993A8] hover:text-[#F5F7FF]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8993A8]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search asset or round..."
                className="pl-9 h-9 text-xs"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-60 rounded-xl" />
            ))}
          </div>
        ) : filteredTrending.length === 0 ? (
          <Card className="p-8 text-center space-y-3">
            <p className="text-sm text-[#8993A8]">No active markets match your current filter.</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setCategory('ALL');
                setSearch('');
              }}
            >
              Reset Filters
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredTrending.map((market) => (
              <MarketCard
                key={market.id}
                market={market}
                livePrice={market.assetSymbol !== 'EVENT' ? prices[market.assetSymbol] : undefined}
                serverNow={serverNow}
                compact={compact}
              />
            ))}
          </div>
        )}
      </section>

      {/* Recently Resolved Ledger */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-[#F5F7FF]">
            Recently Resolved Markets
          </h2>
          <Link to="/markets?status=RESOLVED" className="text-xs text-[#8B7CFF] hover:underline">
            View all resolved
          </Link>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-[#8993A8]">
              Deterministic Settlement Audit
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#8993A8]">
                    <th className="py-3 pr-4 font-medium">Market</th>
                    <th className="py-3 px-4 font-medium">Asset</th>
                    <th className="py-3 px-4 font-medium text-right">Reference</th>
                    <th className="py-3 px-4 font-medium text-right">Settled Price</th>
                    <th className="py-3 px-4 font-medium text-right">Pool Volume</th>
                    <th className="py-3 px-4 font-medium">Outcome</th>
                    <th className="py-3 px-4 font-medium">Origin</th>
                    <th className="py-3 pl-4 font-medium text-right">PDA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {recentlyResolved.map((m) => (
                    <tr key={m.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 pr-4">
                        <Link
                          to={`/markets/${m.id}`}
                          className="font-medium text-[#F5F7FF] hover:text-[#8B7CFF]"
                        >
                          {m.question}
                        </Link>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#8993A8]">{m.assetSymbol}</td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums">
                        {formatPrice(m.openPrice, m.assetSymbol)}
                      </td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums">
                        {formatPrice(m.closePrice, m.assetSymbol)}
                      </td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums">
                        {formatCredits(m.upPoolTotal + m.downPoolTotal)}
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold">
                        <span
                          className={
                            m.outcome === 'UP'
                              ? 'text-[#20C997]'
                              : m.outcome === 'DOWN'
                                ? 'text-[#FF5C70]'
                                : 'text-[#8993A8]'
                          }
                        >
                          {m.outcome ?? m.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#8993A8]">
                        {m.dataOrigin === 'SEEDED_DEMO' ? 'Seeded Demo' : 'Live Round'}
                      </td>
                      <td className="py-3 pl-4 font-mono text-right text-[#8993A8]">
                        {shortenAddress(m.onChainMarketPda, 4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
