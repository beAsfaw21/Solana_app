import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { Market, PricePoint } from '@pulse/shared';
import { usePulse } from '@/contexts/PulseContext';
import { pulseApi } from '@/lib/api';
import { formatPrice, formatTimestamp } from '@/lib/utils';

type ChartRange = '5m' | '15m' | '1h' | 'ALL';

const RANGES: Array<{ value: ChartRange; label: string; windowSec: number | null }> = [
  { value: '5m', label: '5m', windowSec: 300 },
  { value: '15m', label: '15m', windowSec: 900 },
  { value: '1h', label: '1h', windowSec: 3600 },
  { value: 'ALL', label: 'All', windowSec: null },
];

interface PriceTerminalChartProps {
  market: Market;
  livePrice: PricePoint | null;
  wsConnected: boolean;
}

interface RawPoint {
  time: number; // Unix seconds
  price: number;
}

function findNearestTime(sortedTimes: number[], targetSec: number): number | null {
  if (sortedTimes.length === 0) return null;
  const first = sortedTimes[0];
  const last = sortedTimes[sortedTimes.length - 1];
  if (targetSec < first - 3600 || targetSec > last + 3600) {
    return null;
  }
  let best = first;
  let bestDiff = Math.abs(targetSec - first);
  for (const t of sortedTimes) {
    const diff = Math.abs(targetSec - t);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = t;
    }
  }
  return best;
}

export function PriceTerminalChart({ market, livePrice, wsConnected }: PriceTerminalChartProps) {
  const { retryOracle } = usePulse();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  const [range, setRange] = useState<ChartRange>('ALL');
  const [rawPoints, setRawPoints] = useState<RawPoint[]>([]);
  const [historyLoading, setHistoryLoading] = useState(market.assetSymbol !== 'EVENT');
  const [chartError, setChartError] = useState<string | null>(null);
  const [retryingOracle, setRetryingOracle] = useState(false);
  const [hoverPoint, setHoverPoint] = useState<{ price: number; timeSec: number } | null>(null);

  const isAboveRef =
    livePrice && market.openPrice !== null
      ? livePrice.price >= market.openPrice
      : market.closePrice !== null && market.openPrice !== null
        ? market.closePrice >= market.openPrice
        : true;
  const lineColor = isAboveRef ? '#20C997' : '#FF5C70';

  const loadHistory = useCallback(async () => {
    if (market.assetSymbol === 'EVENT') {
      setHistoryLoading(false);
      return;
    }
    setHistoryLoading(true);
    setChartError(null);
    try {
      const res = await pulseApi.getPriceHistory(market.assetSymbol);
      const combined = new Map<number, number>();
      for (const p of res.history) {
        combined.set(p.time, p.price);
      }
      for (const p of market.priceSnapshots) {
        combined.set(p.time, p.price);
      }
      const sorted = Array.from(combined.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([time, price]) => ({ time, price }));
      setRawPoints(sorted);
    } catch (err) {
      setChartError(err instanceof Error ? err.message : 'Unable to load chart history');
    } finally {
      setHistoryLoading(false);
    }
  }, [market.assetSymbol, market.priceSnapshots]);

  useEffect(() => {
    void loadHistory();
  }, [market.id, loadHistory]);

  const visiblePoints = useMemo(() => {
    if (rawPoints.length === 0) return [];
    const cfg = RANGES.find((r) => r.value === range);
    if (!cfg || cfg.windowSec === null) return rawPoints;
    const latestSec = rawPoints[rawPoints.length - 1].time;
    const cutoff = latestSec - cfg.windowSec;
    const sliced = rawPoints.filter((p) => p.time >= cutoff);
    return sliced.length >= 2 ? sliced : rawPoints.slice(-Math.min(rawPoints.length, 30));
  }, [rawPoints, range]);

  // Create chart instance once per market/openPrice
  useEffect(() => {
    if (market.assetSymbol === 'EVENT') return;
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: 360,
      layout: {
        background: { type: ColorType.Solid, color: '#080B14' },
        textColor: '#8993A8',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(245, 247, 255, 0.04)' },
        horzLines: { color: 'rgba(245, 247, 255, 0.05)' },
      },
      rightPriceScale: {
        borderColor: 'rgba(245, 247, 255, 0.08)',
      },
      timeScale: {
        borderColor: 'rgba(245, 247, 255, 0.08)',
        timeVisible: true,
        secondsVisible: true,
      },
      crosshair: {
        vertLine: { color: 'rgba(139, 124, 255, 0.45)' },
        horzLine: { color: 'rgba(139, 124, 255, 0.45)' },
      },
    });

    const areaSeries = chart.addSeries(AreaSeries, {
      lineColor,
      topColor: isAboveRef ? 'rgba(32, 201, 151, 0.22)' : 'rgba(255, 92, 112, 0.22)',
      bottomColor: 'rgba(8, 11, 20, 0.0)',
      lineWidth: 2,
      priceFormat: {
        type: 'price',
        precision: market.assetSymbol === 'JUP' ? 4 : 2,
        minMove: market.assetSymbol === 'JUP' ? 0.0001 : 0.01,
      },
    });

    if (market.openPrice !== null) {
      areaSeries.createPriceLine({
        price: market.openPrice,
        color: '#8B7CFF',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: 'Reference',
      });
    }

    const markersPlugin = createSeriesMarkers(areaSeries, []);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHoverPoint(null);
        return;
      }
      const data = param.seriesData.get(areaSeries);
      if (data && 'value' in data && typeof data.value === 'number' && typeof param.time === 'number') {
        setHoverPoint({ price: data.value, timeSec: param.time });
      } else {
        setHoverPoint(null);
      }
    });

    chartRef.current = chart;
    seriesRef.current = areaSeries;
    markersPluginRef.current = markersPlugin;

    const handleResize = () => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      markersPlugin.detach();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      markersPluginRef.current = null;
    };
  }, [market.id, market.assetSymbol, market.openPrice]);

  // Apply filtered data + opening/closing markers whenever visiblePoints or range changes
  useEffect(() => {
    if (!seriesRef.current || !chartRef.current || market.assetSymbol === 'EVENT') return;
    if (visiblePoints.length === 0) return;

    const seriesData = visiblePoints.map((p) => ({
      time: p.time as UTCTimestamp,
      value: p.price,
    }));
    seriesRef.current.setData(seriesData);

    // Build Opening & Closing/Resolved markers snapped to chart timestamps
    const times = visiblePoints.map((p) => p.time);
    const markers: SeriesMarker<Time>[] = [];
    const openSec = Math.floor(market.openedAt / 1000);
    const closeSec = Math.floor((market.resolvedAt ?? market.closesAt) / 1000);

    const openSnap = findNearestTime(times, openSec);
    if (openSnap !== null) {
      markers.push({
        time: openSnap as UTCTimestamp,
        position: 'belowBar',
        color: '#8B7CFF',
        shape: 'arrowUp',
        text: 'Open',
      });
    }

    const closeSnap = findNearestTime(times, closeSec);
    if (closeSnap !== null && closeSnap !== openSnap) {
      markers.push({
        time: closeSnap as UTCTimestamp,
        position: 'aboveBar',
        color: market.status === 'RESOLVED' ? '#20C997' : '#8993A8',
        shape: 'arrowDown',
        text: market.status === 'RESOLVED' ? 'Settled' : 'Close',
      });
    }

    markers.sort((a, b) => Number(a.time) - Number(b.time));
    markersPluginRef.current?.setMarkers(markers);
    chartRef.current.timeScale().fitContent();
  }, [visiblePoints, market.openedAt, market.closesAt, market.resolvedAt, market.status, market.assetSymbol]);

  // Append live Pyth tick updates without rebuilding chart
  useEffect(() => {
    if (!seriesRef.current || !livePrice || market.assetSymbol === 'EVENT') return;
    seriesRef.current.applyOptions({
      lineColor,
      topColor: isAboveRef ? 'rgba(32, 201, 151, 0.22)' : 'rgba(255, 92, 112, 0.22)',
    });
    seriesRef.current.update({
      time: livePrice.publishTime as UTCTimestamp,
      value: livePrice.price,
    });
  }, [livePrice, isAboveRef, lineColor, market.assetSymbol]);

  if (market.assetSymbol === 'EVENT') {
    const total = market.upPoolTotal + market.downPoolTotal;
    const upPct = total > 0 ? Math.round((market.upPoolTotal / total) * 100) : 50;
    const downPct = 100 - upPct;

    return (
      <div className="rounded-xl border border-white/[0.08] bg-[#080B14] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#8993A8]">Binary Event Pool Consensus</p>
            <h3 className="font-display text-lg font-semibold text-[#F5F7FF]">
              {market.resolutionSource}
            </h3>
          </div>
          <span className="font-mono text-xs text-[#8993A8] tabular-nums">
            Total Pool: {total.toLocaleString()} Credits
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-sm font-mono tabular-nums">
            <span className="text-[#20C997]">YES / UP · {upPct}%</span>
            <span className="text-[#FF5C70]">NO / DOWN · {downPct}%</span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-md bg-[#182235] flex">
            <div className="h-full bg-[#20C997] transition-all duration-200" style={{ width: `${upPct}%` }} />
            <div className="h-full bg-[#FF5C70] transition-all duration-200" style={{ width: `${downPct}%` }} />
          </div>
        </div>

        <p className="text-sm text-[#8993A8] leading-relaxed">{market.resolutionMethodology}</p>
      </div>
    );
  }

  const isStale = Boolean(livePrice?.isStale) || !wsConnected;
  const activeDisplayPrice = hoverPoint?.price ?? livePrice?.price ?? market.closePrice ?? market.openPrice;
  const activeDeltaPct =
    activeDisplayPrice !== null && market.openPrice !== null && market.openPrice > 0
      ? ((activeDisplayPrice - market.openPrice) / market.openPrice) * 100
      : null;

  const handleRetryOracle = async () => {
    setRetryingOracle(true);
    try {
      await retryOracle();
      await loadHistory();
    } finally {
      setRetryingOracle(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Top Bar: Crosshair Readout + Time Range Selector + Feed Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {activeDisplayPrice !== null && (
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <span className="text-sm font-semibold text-[#F5F7FF]">
                {formatPrice(activeDisplayPrice, market.assetSymbol)}
              </span>
              {activeDeltaPct !== null && (
                <span className={activeDeltaPct >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'}>
                  {activeDeltaPct >= 0 ? '+' : ''}
                  {activeDeltaPct.toFixed(2)}% vs Ref
                </span>
              )}
            </div>
          )}
          <span className="text-[#8993A8] font-mono tabular-nums">
            {hoverPoint
              ? formatTimestamp(hoverPoint.timeSec * 1000)
              : livePrice
                ? `Updated ${formatTimestamp(livePrice.publishTime * 1000)}`
                : market.resolutionSource}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div
            className="inline-flex items-center gap-1 rounded-lg bg-[#182235] p-0.5 border border-white/[0.06]"
            role="group"
            aria-label="Chart time range"
          >
            {RANGES.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => setRange(r.value)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-mono font-medium cursor-pointer transition-colors ${
                  range === r.value
                    ? 'bg-[#111827] text-[#F5F7FF]'
                    : 'text-[#8993A8] hover:text-[#F5F7FF]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="font-mono">
            {isStale ? (
              <span className="text-[#FF5C70]">
                {wsConnected ? 'Stale Baseline' : 'WS Reconnecting'}
              </span>
            ) : (
              <span className="text-[#20C997]">Pyth Live</span>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Stale / Unavailable Recovery Banner */}
      {isStale && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FF5C70]/25 bg-[#FF5C70]/5 px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2 text-[#F5F7FF]">
            <AlertTriangle className="h-3.5 w-3.5 text-[#FF5C70] shrink-0" />
            <span>
              Pyth Hermes v2 live stream is currently unavailable or delayed (&gt;30s). Displaying seeded baseline ticks; live settlement enforces fresh oracle checks.
            </span>
          </div>
          <button
            type="button"
            disabled={retryingOracle}
            onClick={() => void handleRetryOracle()}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#111827] px-2.5 py-1 font-mono text-[11px] text-[#F5F7FF] hover:border-white/25 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${retryingOracle ? 'animate-spin' : ''}`} />
            Retry Oracle
          </button>
        </div>
      )}

      {/* Chart Canvas */}
      <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#080B14]">
        <div ref={containerRef} className="w-full h-[360px]" />
        {historyLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#080B14]/85 text-xs text-[#8993A8]">
            Loading Pyth price history...
          </div>
        )}
        {chartError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#080B14]/95 p-4 text-center">
            <p className="text-xs text-[#FF5C70]">{chartError}</p>
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="rounded-md border border-white/[0.1] bg-[#111827] px-3 py-1.5 text-xs text-[#F5F7FF] hover:border-white/25 cursor-pointer"
            >
              Reload Chart Data
            </button>
          </div>
        )}
      </div>

      {/* Bottom Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8993A8] font-mono tabular-nums">
        <span>
          Source: {market.resolutionSource}
          {livePrice ? ` · Conf ±$${livePrice.confidence.toFixed(market.assetSymbol === 'JUP' ? 4 : 2)}` : ''}
        </span>
        <span>
          Dashed Purple: Reference · Arrows: Open / Close Markers
        </span>
      </div>
    </div>
  );
}
