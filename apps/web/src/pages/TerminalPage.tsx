import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowUpRight, Clock } from 'lucide-react';
import { PYTH_FEED_LIST, type AssetSymbol } from '@pulse/shared';
import { AssetIcon } from '@/components/ui/AssetIcon';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { TradingTerminalChart } from '@/components/charts/TradingTerminalChart';
import { ParticipationPanel } from '@/components/markets/ParticipationPanel';
import { usePulse } from '@/contexts/PulseContext';
import { formatCountdown, formatPrice } from '@/lib/utils';

const TERMINAL_ASSETS: Array<Exclude<AssetSymbol, 'EVENT'>> = ['SOL', 'BTC', 'ETH', 'JUP'];

export function TerminalPage() {
  const { asset: routeAsset } = useParams<{ asset?: string }>();
  const navigate = useNavigate();
  const { markets, prices, positions, wsState, serverNow, loading, refreshAll } = usePulse();

  const initialAsset = useMemo<Exclude<AssetSymbol, 'EVENT'>>(() => {
    const upper = String(routeAsset || 'SOL').toUpperCase();
    return TERMINAL_ASSETS.includes(upper as Exclude<AssetSymbol, 'EVENT'>)
      ? (upper as Exclude<AssetSymbol, 'EVENT'>)
      : 'SOL';
  }, [routeAsset]);

  const [selectedAsset, setSelectedAsset] = useState<Exclude<AssetSymbol, 'EVENT'>>(initialAsset);
  const [selectedMarketId, setSelectedMarketId] = useState<string>('');

  useEffect(() => {
    setSelectedAsset(initialAsset);
  }, [initialAsset]);

  const assetMarkets = useMemo(() => {
    return markets
      .filter((m) => m.assetSymbol === selectedAsset)
      .sort((a, b) => {
        const aOpen = a.status === 'OPEN' ? 1 : 0;
        const bOpen = b.status === 'OPEN' ? 1 : 0;
        if (aOpen !== bOpen) return bOpen - aOpen;
        return b.closesAt - a.closesAt;
      });
  }, [markets, selectedAsset]);

  useEffect(() => {
    if (assetMarkets.length === 0) {
      setSelectedMarketId('');
      return;
    }
    const stillExists = assetMarkets.some((m) => m.id === selectedMarketId);
    if (!stillExists) {
      setSelectedMarketId(assetMarkets[0].id);
    }
  }, [assetMarkets, selectedMarketId]);

  const activeMarket = useMemo(() => {
    return assetMarkets.find((m) => m.id === selectedMarketId) ?? assetMarkets[0] ?? null;
  }, [assetMarkets, selectedMarketId]);

  const marketPositions = useMemo(() => {
    if (!activeMarket) return [];
    return positions.filter((p) => p.marketId === activeMarket.id);
  }, [positions, activeMarket]);

  const handleSelectAsset = (asset: Exclude<AssetSymbol, 'EVENT'>) => {
    setSelectedAsset(asset);
    navigate(`/terminal/${asset}`, { replace: true });
  };

  if (loading && markets.length === 0) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-5">
        <Skeleton className="h-14 rounded-xl" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Skeleton className="lg:col-span-8 h-[600px] rounded-xl" />
          <Skeleton className="lg:col-span-4 h-[520px] rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-5 pulse-page-enter">
      {/* Top Asset & Market Round Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#111827] px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {PYTH_FEED_LIST.map((feed) => {
            const tick = prices[feed.symbol];
            const active = selectedAsset === feed.symbol;
            return (
              <button
                key={feed.symbol}
                type="button"
                onClick={() => handleSelectAsset(feed.symbol)}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#8B7CFF]/50 bg-[#182235] text-[#F5F7FF]'
                    : 'border-white/[0.06] bg-[#080B14] text-[#8993A8] hover:text-[#F5F7FF]'
                }`}
              >
                <AssetIcon asset={feed.symbol} size="sm" />
                <div className="leading-tight">
                  <div className="text-xs font-semibold text-[#F5F7FF]">{feed.pair}</div>
                  <div className="font-mono text-[11px] tabular-nums text-[#8993A8]">
                    {tick ? formatPrice(tick.price, feed.symbol) : '—'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {assetMarkets.length > 0 && (
            <select
              aria-label="Select prediction round"
              value={activeMarket?.id ?? ''}
              onChange={(e) => setSelectedMarketId(e.target.value)}
              className="h-10 max-w-xs sm:max-w-sm rounded-lg border border-white/[0.1] bg-[#080B14] px-3 text-xs text-[#F5F7FF]"
            >
              {assetMarkets.map((m) => (
                <option key={m.id} value={m.id}>
                  [{m.status}] {m.durationLabel} · {m.question}
                </option>
              ))}
            </select>
          )}

          {activeMarket && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/markets/${activeMarket.id}`}>
                Full Market Details
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>
      </div>

      {!activeMarket ? (
        <Card className="p-8 text-center space-y-3">
          <p className="text-sm text-[#8993A8]">
            No prediction markets exist yet for {selectedAsset}.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/markets">Browse All Markets</Link>
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* TradingView Lightweight Charts Terminal */}
          <div className="lg:col-span-8 space-y-4">
            <Card className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <AssetIcon asset={activeMarket.assetSymbol} size="md" />
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-[#8993A8]">
                      <span>{activeMarket.durationLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[#F5F7FF]">{activeMarket.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeMarket.resolutionSource}</span>
                    </div>
                    <h1 className="font-display text-lg sm:text-xl font-bold text-[#F5F7FF] leading-snug">
                      {activeMarket.question}
                    </h1>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 font-mono text-xs text-[#8993A8] tabular-nums shrink-0">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    {activeMarket.status === 'OPEN'
                      ? formatCountdown(activeMarket.closesAt, serverNow)
                      : activeMarket.outcome ?? activeMarket.status}
                  </span>
                </div>
              </div>

              <TradingTerminalChart
                market={activeMarket}
                liveOraclePrice={prices[selectedAsset] ?? null}
                wsConnected={wsState === 'connected'}
              />
            </Card>
          </div>

          {/* Live Participation Ticket */}
          <div className="lg:col-span-4 space-y-5">
            <ParticipationPanel
              market={activeMarket}
              userPositions={marketPositions}
              onParticipated={refreshAll}
            />
          </div>
        </div>
      )}
    </div>
  );
}
