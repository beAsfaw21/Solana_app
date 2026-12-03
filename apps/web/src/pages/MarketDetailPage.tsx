import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ExternalLink, Info, Lock, RotateCcw } from 'lucide-react';
import type { ActivityEvent, Market, Position } from '@pulse/shared';
import { AssetIcon } from '@/components/ui/AssetIcon';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PriceTerminalChart } from '@/components/charts/PriceTerminalChart';
import { ParticipationPanel } from '@/components/markets/ParticipationPanel';
import { usePulse } from '@/contexts/PulseContext';
import { pulseApi } from '@/lib/api';
import {
  devnetExplorerAddressUrl,
  devnetExplorerTxUrl,
  formatCountdown,
  formatCredits,
  formatPrice,
  formatTimestamp,
  shortenAddress,
} from '@/lib/utils';

export function MarketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { markets, prices, wsState, serverNow, session } = usePulse();

  const [detailMarket, setDetailMarket] = useState<Market | null>(null);
  const [marketActivity, setMarketActivity] = useState<ActivityEvent[]>([]);
  const [userPositions, setUserPositions] = useState<Position[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      const res = await pulseApi.getMarketDetail(id);
      setDetailMarket(res.market);
      setMarketActivity(res.activity);
      setUserPositions(res.userPositions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load market');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, session?.walletAddress]);

  const liveMarket = markets.find((m) => m.id === id) ?? detailMarket;

  if (loading) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <Skeleton className="h-8 w-40" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Skeleton className="lg:col-span-8 h-[480px] rounded-xl" />
          <Skeleton className="lg:col-span-4 h-[480px] rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !liveMarket) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-8">
        <Card className="p-8 text-center space-y-4">
          <p className="text-sm text-[#FF5C70]">{error || 'Market not found'}</p>
          <div className="flex items-center justify-center gap-3">
            <Button variant="outline" onClick={() => void loadDetail()}>
              Retry
            </Button>
            <Button asChild variant="secondary">
              <Link to="/markets">Back to Markets</Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const liveSpot =
    liveMarket.assetSymbol !== 'EVENT' ? prices[liveMarket.assetSymbol] ?? null : null;

  const effectiveSpotPrice =
    liveMarket.status === 'RESOLVED' && liveMarket.closePrice !== null
      ? liveMarket.closePrice
      : liveSpot?.price ?? null;

  const priceDelta =
    effectiveSpotPrice !== null && liveMarket.openPrice !== null && liveMarket.openPrice > 0
      ? effectiveSpotPrice - liveMarket.openPrice
      : null;

  const priceDeltaPct =
    priceDelta !== null && liveMarket.openPrice
      ? (priceDelta / liveMarket.openPrice) * 100
      : null;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-6 pulse-page-enter">
      {/* Top Breadcrumb + Metadata */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/markets"
          className="inline-flex items-center gap-1.5 text-sm text-[#8993A8] hover:text-[#F5F7FF]"
        >
          <ArrowLeft className="h-4 w-4" />
          All Markets
        </Link>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[#8993A8]">
          <span>{liveMarket.category.replace('_', ' ')}</span>
          <span aria-hidden="true">·</span>
          <span>{liveMarket.durationLabel}</span>
          <span aria-hidden="true">·</span>
          <span>
            {liveMarket.dataOrigin === 'SEEDED_DEMO' ? 'Seeded Demo Market' : 'Live Protocol Round'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono font-semibold text-[#F5F7FF]">{liveMarket.status}</span>
        </div>
      </div>

      {/* Dedicated Non-Open Lifecycle Status / Settlement Banner */}
      {liveMarket.status !== 'OPEN' && (
        <div
          className={`rounded-xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs ${
            liveMarket.status === 'RESOLVED'
              ? 'border-[#20C997]/30 bg-[#20C997]/5'
              : liveMarket.status === 'REFUNDED' || liveMarket.status === 'CANCELLED'
                ? 'border-white/[0.12] bg-[#111827]'
                : 'border-[#8B7CFF]/35 bg-[#8B7CFF]/10'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {liveMarket.status === 'RESOLVED' ? (
              <CheckCircle2 className="h-4 w-4 text-[#20C997] shrink-0" />
            ) : liveMarket.status === 'REFUNDED' || liveMarket.status === 'CANCELLED' ? (
              <RotateCcw className="h-4 w-4 text-[#8993A8] shrink-0" />
            ) : liveMarket.status === 'LOCKED' || liveMarket.status === 'RESOLVING' ? (
              <Lock className="h-4 w-4 text-[#8B7CFF] shrink-0" />
            ) : (
              <Info className="h-4 w-4 text-[#FF5C70] shrink-0" />
            )}
            <div className="space-y-0.5">
              <div className="font-medium text-[#F5F7FF]">
                {liveMarket.status === 'RESOLVED' &&
                  `Market Resolved · Winning Outcome: ${liveMarket.outcome ?? 'Settled'}`}
                {liveMarket.status === 'LOCKED' &&
                  'Market Locked · Participation closed while awaiting final resolution window.'}
                {liveMarket.status === 'RESOLVING' &&
                  'Resolution In Progress · Waiting for final oracle settlement verification.'}
                {(liveMarket.status === 'REFUNDED' || liveMarket.status === 'CANCELLED') &&
                  'Market Cancelled & Refunded · 100% of participant credits returned.'}
                {liveMarket.status === 'DISPUTED' &&
                  'Market Under Review · Settlement paused pending dispute resolution.'}
              </div>
              {liveMarket.resolvedAt && (
                <div className="text-[#8993A8] font-mono">
                  Settled at {formatTimestamp(liveMarket.resolvedAt)}
                  {liveMarket.closePrice !== null &&
                    ` · Close Price ${formatPrice(liveMarket.closePrice, liveMarket.assetSymbol)}`}
                </div>
              )}
            </div>
          </div>

          {liveMarket.resolutionTxSignature && (
            <a
              href={devnetExplorerTxUrl(liveMarket.resolutionTxSignature)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[#8B7CFF] hover:underline"
            >
              Verify Tx {shortenAddress(liveMarket.resolutionTxSignature, 6)}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Chart + Rules + Activity */}
        <div className="lg:col-span-8 space-y-6">
          <Card className="p-6 space-y-5">
            <div className="flex items-start gap-3.5">
              <AssetIcon asset={liveMarket.assetSymbol} size="lg" />
              <div className="space-y-1.5 min-w-0">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F7FF] leading-tight">
                  {liveMarket.question}
                </h1>
                <p className="text-sm text-[#8993A8]">{liveMarket.description}</p>
              </div>
            </div>

            {/* Key Market Telemetry Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                <span className="text-xs text-[#8993A8] block">Reference Price</span>
                <span className="font-mono text-base font-semibold text-[#F5F7FF] tabular-nums">
                  {liveMarket.assetSymbol === 'EVENT'
                    ? 'Binary Threshold'
                    : formatPrice(liveMarket.openPrice, liveMarket.assetSymbol)}
                </span>
              </div>

              <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                <span className="text-xs text-[#8993A8] block">
                  {liveMarket.status === 'RESOLVED' ? 'Settled Price' : 'Oracle Spot'}
                </span>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span
                    className={`text-base font-semibold ${
                      priceDelta !== null && priceDelta < 0 ? 'text-[#FF5C70]' : 'text-[#20C997]'
                    }`}
                  >
                    {effectiveSpotPrice !== null
                      ? formatPrice(effectiveSpotPrice, liveMarket.assetSymbol)
                      : 'Consensus'}
                  </span>
                  {priceDeltaPct !== null && (
                    <span
                      className={`text-[11px] ${
                        priceDeltaPct >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'
                      }`}
                    >
                      {priceDeltaPct >= 0 ? '+' : ''}
                      {priceDeltaPct.toFixed(2)}%
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                <span className="text-xs text-[#8993A8] block">
                  {liveMarket.status === 'OPEN' ? 'Closes In' : 'Outcome'}
                </span>
                <span className="font-mono text-base font-semibold text-[#F5F7FF] tabular-nums">
                  {liveMarket.status === 'OPEN'
                    ? formatCountdown(liveMarket.closesAt, serverNow)
                    : liveMarket.outcome
                      ? liveMarket.outcome
                      : liveMarket.status}
                </span>
              </div>

              <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                <span className="text-xs text-[#8993A8] block">Total Pool Volume</span>
                <span className="font-mono text-base font-semibold text-[#8B7CFF] tabular-nums">
                  {formatCredits(liveMarket.upPoolTotal + liveMarket.downPoolTotal)} Cr
                </span>
              </div>
            </div>

            <PriceTerminalChart
              market={liveMarket}
              livePrice={liveSpot}
              wsConnected={wsState === 'connected'}
            />
          </Card>

          {/* Rules, History & Activity Tabs */}
          <Card className="p-6">
            <Tabs defaultValue="rules">
              <TabsList>
                <TabsTrigger value="rules">Rules &amp; Oracle</TabsTrigger>
                <TabsTrigger value="activity">
                  Market Activity ({marketActivity.length})
                </TabsTrigger>
                <TabsTrigger value="snapshots">
                  Price Snapshots ({liveMarket.priceSnapshots.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="rules" className="space-y-4">
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-[#F5F7FF]">
                    Deterministic Settlement Methodology
                  </h3>
                  <p className="text-sm text-[#8993A8] leading-relaxed">
                    {liveMarket.resolutionMethodology}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-white/[0.06] text-xs">
                  <div className="space-y-1">
                    <span className="text-[#8993A8] block">Resolution Source</span>
                    <span className="text-[#F5F7FF] font-medium">
                      {liveMarket.resolutionSource}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[#8993A8] block">Opening Timestamp</span>
                    <span className="font-mono text-[#F5F7FF]">
                      {formatTimestamp(liveMarket.openedAt)}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[#8993A8] block">Closing Timestamp</span>
                    <span className="font-mono text-[#F5F7FF]">
                      {formatTimestamp(liveMarket.closesAt)}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[#8993A8] block">Solana Market PDA (Devnet)</span>
                    <a
                      href={devnetExplorerAddressUrl(liveMarket.onChainMarketPda)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[#8B7CFF] hover:underline"
                    >
                      {shortenAddress(liveMarket.onChainMarketPda, 6)}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  {liveMarket.pythFeedId && (
                    <div className="sm:col-span-2 space-y-1">
                      <span className="text-[#8993A8] block">Pyth Feed ID</span>
                      <span className="font-mono text-[#8993A8] break-all">
                        {liveMarket.pythFeedId}
                      </span>
                    </div>
                  )}
                  {liveMarket.resolutionTxSignature && (
                    <div className="sm:col-span-2 space-y-1">
                      <span className="text-[#8993A8] block">Resolution Reference</span>
                      <a
                        href={devnetExplorerTxUrl(liveMarket.resolutionTxSignature)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[#20C997] hover:underline"
                      >
                        {shortenAddress(liveMarket.resolutionTxSignature, 10)}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="activity">
                {marketActivity.length === 0 ? (
                  <p className="text-sm text-[#8993A8] py-4">
                    No participation events recorded in this market yet.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.06] text-xs">
                    {marketActivity.map((ev) => (
                      <div key={ev.id} className="py-3 flex items-center justify-between gap-4">
                        <div className="space-y-0.5">
                          <div className="font-medium text-[#F5F7FF]">
                            {ev.type.replaceAll('_', ' ')}
                            {ev.side ? ` · ${ev.side}` : ''}
                          </div>
                          <div className="text-[#8993A8]">{ev.note}</div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          {ev.amount !== null && (
                            <div className="text-[#F5F7FF]">{formatCredits(ev.amount)} Cr</div>
                          )}
                          <div className="text-[#8993A8]">
                            {shortenAddress(ev.walletAddress, 4)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="snapshots">
                {liveMarket.priceSnapshots.length === 0 ? (
                  <p className="text-sm text-[#8993A8] py-4">
                    Price snapshot series applies to Pyth crypto price markets.
                  </p>
                ) : (
                  <div className="max-h-64 overflow-y-auto">
                    <table className="w-full text-left text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-white/[0.08] text-[#8993A8]">
                          <th className="py-2">Time</th>
                          <th className="py-2 text-right">Pyth Price</th>
                          <th className="py-2 text-right">Confidence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {[...liveMarket.priceSnapshots].reverse().slice(0, 25).map((s) => (
                          <tr key={s.time}>
                            <td className="py-2 text-[#8993A8]">
                              {formatTimestamp(s.time * 1000)}
                            </td>
                            <td className="py-2 text-right text-[#F5F7FF]">
                              {formatPrice(s.price, liveMarket.assetSymbol)}
                            </td>
                            <td className="py-2 text-right text-[#8993A8]">
                              ±${s.confidence.toFixed(4)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </Card>
        </div>

        {/* Right: Participation Ticket & User Positions */}
        <div className="lg:col-span-4 space-y-6">
          <ParticipationPanel
            market={liveMarket}
            userPositions={userPositions}
            onParticipated={loadDetail}
          />

          {userPositions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Your Positions in This Round</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {userPositions.map((pos) => (
                  <div
                    key={pos.id}
                    className="rounded-lg border border-white/[0.06] bg-[#080B14] p-3 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span
                        className={`font-semibold ${
                          pos.side === 'UP' ? 'text-[#20C997]' : 'text-[#FF5C70]'
                        }`}
                      >
                        {pos.side}
                      </span>
                      <span className="text-[#8993A8] ml-2">{pos.status}</span>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-[#F5F7FF]">{formatCredits(pos.amount)} Cr</div>
                      {pos.status !== 'ACTIVE' && (
                        <div
                          className={
                            pos.realizedPnl >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'
                          }
                        >
                          P&amp;L: {pos.realizedPnl >= 0 ? '+' : ''}
                          {formatCredits(pos.realizedPnl)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
