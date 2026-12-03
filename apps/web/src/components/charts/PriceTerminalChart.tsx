import { useEffect, useRef, useState } from 'react';
import { AreaSeries, ColorType, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import type { Market, PricePoint } from '@pulse/shared';
import { pulseApi } from '@/lib/api';
import { formatPrice } from '@/lib/utils';

interface PriceTerminalChartProps {
  market: Market;
  livePrice: PricePoint | null;
  wsConnected: boolean;
}

export function PriceTerminalChart({ market, livePrice, wsConnected }: PriceTerminalChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const [historyLoading, setHistoryLoading] = useState(market.assetSymbol !== 'EVENT');
  const [chartError, setChartError] = useState<string | null>(null);

  const isAboveRef =
    livePrice && market.openPrice !== null
      ? livePrice.price >= market.openPrice
      : true;
  const lineColor = isAboveRef ? '#20C997' : '#FF5C70';

  useEffect(() => {
    if (market.assetSymbol === 'EVENT') {
      setHistoryLoading(false);
      return;
    }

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
        vertLine: { color: 'rgba(139, 124, 255, 0.4)' },
        horzLine: { color: 'rgba(139, 124, 255, 0.4)' },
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

    chartRef.current = chart;
    seriesRef.current = areaSeries;

    let cancelled = false;
    setHistoryLoading(true);
    setChartError(null);

    pulseApi
      .getPriceHistory(market.assetSymbol)
      .then((res) => {
        if (cancelled) return;
        const combined = new Map<number, number>();
        for (const p of res.history) {
          combined.set(p.time, p.price);
        }
        for (const p of market.priceSnapshots) {
          combined.set(p.time, p.price);
        }
        const sorted = Array.from(combined.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([time, value]) => ({
            time: time as UTCTimestamp,
            value,
          }));
        if (sorted.length > 0) {
          areaSeries.setData(sorted);
          chart.timeScale().fitContent();
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setChartError(err instanceof Error ? err.message : 'Unable to load chart history');
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });

    const handleResize = () => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [market.id, market.assetSymbol, market.openPrice]);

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

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-3 text-[#8993A8]">
          <span>{market.resolutionSource}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Ref: {formatPrice(market.openPrice, market.assetSymbol)}
          </span>
          {livePrice && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Conf: ±${livePrice.confidence.toFixed(market.assetSymbol === 'JUP' ? 4 : 2)}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono">
          {isStale ? (
            <span className="text-[#FF5C70]">
              Stale Feed ({wsConnected ? 'Oracle delayed >30s' : 'Reconnecting WebSocket'})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[#20C997]">
              <span className="h-2 w-2 rounded-full bg-[#20C997]" aria-hidden="true" />
              Live Pyth Feed
            </span>
          )}
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#080B14]">
        <div ref={containerRef} className="w-full h-[360px]" />
        {historyLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#080B14]/80 text-xs text-[#8993A8]">
            Loading Pyth price history...
          </div>
        )}
        {chartError && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#080B14]/90 text-xs text-[#FF5C70]">
            {chartError}
          </div>
        )}
      </div>
    </div>
  );
}
