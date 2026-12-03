import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  Activity,
  AlertTriangle,
  BarChart2,
  Crosshair,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import {
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateSMA,
  calculateImpliedProbabilities,
  type ChartType,
  type ExchangeDataSource,
  type ExchangeTicker24h,
  type Market,
  type OHLCVCandle,
  type PricePoint,
  type Timeframe,
} from '@pulse/shared';
import { AssetIcon } from '@/components/ui/AssetIcon';
import { usePulse } from '@/contexts/PulseContext';
import { pulseApi } from '@/lib/api';
import { formatCountdown, formatCredits, formatPrice, formatTimestamp } from '@/lib/utils';

interface TradingTerminalChartProps {
  market: Market;
  liveOraclePrice: PricePoint | null;
  wsConnected: boolean;
}

interface IndicatorConfig {
  ema9: boolean;
  ema21: boolean;
  ema50: boolean;
  sma20: boolean;
  rsi14: boolean;
  macd: boolean;
}

interface ChartDisplaySettings {
  showGrid: boolean;
  showMarketOverlay: boolean;
  logScale: boolean;
  autoScale: boolean;
}

const TIMEFRAMES: Array<{ value: Timeframe; label: string }> = [
  { value: '1m', label: '1m' },
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '30m', label: '30m' },
  { value: '1h', label: '1H' },
  { value: '4h', label: '4H' },
  { value: '1d', label: '1D' },
  { value: '1w', label: '1W' },
];

const DEFAULT_INDICATORS: IndicatorConfig = {
  ema9: true,
  ema21: true,
  ema50: false,
  sma20: false,
  rsi14: false,
  macd: false,
};

const DEFAULT_SETTINGS: ChartDisplaySettings = {
  showGrid: true,
  showMarketOverlay: true,
  logScale: false,
  autoScale: true,
};

function findNearestCandleTime(sortedTimes: number[], targetSec: number): number | null {
  if (sortedTimes.length === 0) return null;
  const first = sortedTimes[0];
  const last = sortedTimes[sortedTimes.length - 1];
  if (targetSec < first - 86400 || targetSec > last + 86400) {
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

function formatCompactVolume(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(2)}K`;
  return val.toFixed(2);
}

export function TradingTerminalChart({
  market,
  liveOraclePrice,
  wsConnected,
}: TradingTerminalChartProps) {
  const {
    exchangeHealth,
    serverNow,
    retryOracle,
    subscribeKlineUpdates,
    requestKlineStream,
  } = usePulse();

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<
    ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | ISeriesApi<'Area'> | null
  >(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema9SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema21SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const sma20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdHistSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const macdLineSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdSignalSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const oraclePriceLineRef = useRef<IPriceLine | null>(null);
  const refPriceLineRef = useRef<IPriceLine | null>(null);
  const closePriceLineRef = useRef<IPriceLine | null>(null);

  const candlesRef = useRef<OHLCVCandle[]>([]);

  const [timeframe, setTimeframe] = useState<Timeframe>('1m');
  const [chartType, setChartType] = useState<ChartType>('candlestick');
  const [showVolume, setShowVolume] = useState(true);
  const [crosshairMode, setCrosshairMode] = useState<'normal' | 'magnet' | 'off'>('normal');
  const [indicators, setIndicators] = useState<IndicatorConfig>(DEFAULT_INDICATORS);
  const [settings, setSettings] = useState<ChartDisplaySettings>(DEFAULT_SETTINGS);

  const [indicatorMenuOpen, setIndicatorMenuOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [candles, setCandles] = useState<OHLCVCandle[]>([]);
  const [ticker24h, setTicker24h] = useState<ExchangeTicker24h | null>(null);
  const [dataSource, setDataSource] = useState<ExchangeDataSource>('BINANCE_SPOT');
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(market.assetSymbol !== 'EVENT');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hoveredCandle, setHoveredCandle] = useState<OHLCVCandle | null>(null);
  const [retryingOracle, setRetryingOracle] = useState(false);

  const assetSymbol = market.assetSymbol;
  const priceDecimals = assetSymbol === 'JUP' ? 4 : 2;
  const minPriceMove = assetSymbol === 'JUP' ? 0.0001 : 0.01;

  // Load historical OHLCV candles whenever asset or timeframe changes
  const loadHistoricalCandles = useCallback(async () => {
    if (assetSymbol === 'EVENT') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      requestKlineStream(assetSymbol, timeframe);
      const res = await pulseApi.getMarketDataCandles(assetSymbol, timeframe, 300);
      candlesRef.current = res.candles;
      setCandles(res.candles);
      setTicker24h(res.ticker24h);
      setDataSource(res.source);
      setFetchedAt(res.fetchedAt);
      setHoveredCandle(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load market candles');
    } finally {
      setLoading(false);
    }
  }, [assetSymbol, timeframe, requestKlineStream]);

  useEffect(() => {
    void loadHistoricalCandles();
  }, [loadHistoricalCandles, market.id]);

  // Listen to native fullscreen exit (Esc key)
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen((prev) => (prev ? false : prev));
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        }
      } catch {
        // Iframe may restrict native Fullscreen API; CSS fixed fullscreen fallback stays active
      }
    } else {
      setIsFullscreen(false);
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        }
      } catch {
        // Safe ignore
      }
    }
  };

  // Compute chart height dynamically from active panes & fullscreen state
  const chartHeight = useMemo(() => {
    const extraPanes =
      (showVolume ? 1 : 0) + (indicators.rsi14 ? 1 : 0) + (indicators.macd ? 1 : 0);
    if (isFullscreen) {
      return Math.max(460, window.innerHeight - 230);
    }
    return 400 + extraPanes * 95;
  }, [showVolume, indicators.rsi14, indicators.macd, isFullscreen]);

  // Build / rebuild chart structure when panes, series type, or indicators change
  useEffect(() => {
    if (assetSymbol === 'EVENT') return;
    const container = chartContainerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth || 800,
      height: chartHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#080B14' },
        textColor: '#8993A8',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
        panes: {
          separatorColor: 'rgba(245, 247, 255, 0.08)',
          separatorHoverColor: 'rgba(139, 124, 255, 0.35)',
          enableResize: true,
        },
      },
      grid: {
        vertLines: {
          color: settings.showGrid ? 'rgba(245, 247, 255, 0.04)' : 'transparent',
        },
        horzLines: {
          color: settings.showGrid ? 'rgba(245, 247, 255, 0.05)' : 'transparent',
        },
      },
      rightPriceScale: {
        borderColor: 'rgba(245, 247, 255, 0.08)',
        autoScale: settings.autoScale,
        mode: settings.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor: 'rgba(245, 247, 255, 0.08)',
        timeVisible: true,
        secondsVisible: timeframe === '1m',
        rightOffset: 6,
      },
      crosshair: {
        mode:
          crosshairMode === 'magnet'
            ? CrosshairMode.Magnet
            : crosshairMode === 'off'
              ? CrosshairMode.Hidden
              : CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(139, 124, 255, 0.45)',
          labelBackgroundColor: '#182235',
        },
        horzLine: {
          color: 'rgba(139, 124, 255, 0.45)',
          labelBackgroundColor: '#182235',
        },
      },
    });

    // Main Series in Pane 0
    let mainSeries:
      | ISeriesApi<'Candlestick'>
      | ISeriesApi<'Line'>
      | ISeriesApi<'Area'>;

    if (chartType === 'candlestick') {
      mainSeries = chart.addSeries(
        CandlestickSeries,
        {
          upColor: '#20C997',
          downColor: '#FF5C70',
          wickUpColor: '#20C997',
          wickDownColor: '#FF5C70',
          borderUpColor: '#20C997',
          borderDownColor: '#FF5C70',
          priceFormat: {
            type: 'price',
            precision: priceDecimals,
            minMove: minPriceMove,
          },
        },
        0,
      );
    } else if (chartType === 'line') {
      mainSeries = chart.addSeries(
        LineSeries,
        {
          color: '#8B7CFF',
          lineWidth: 2,
          priceFormat: {
            type: 'price',
            precision: priceDecimals,
            minMove: minPriceMove,
          },
        },
        0,
      );
    } else {
      mainSeries = chart.addSeries(
        AreaSeries,
        {
          lineColor: '#20C997',
          topColor: 'rgba(32, 201, 151, 0.24)',
          bottomColor: 'rgba(8, 11, 20, 0.0)',
          lineWidth: 2,
          priceFormat: {
            type: 'price',
            precision: priceDecimals,
            minMove: minPriceMove,
          },
        },
        0,
      );
    }

    // Overlay Moving Averages (Pane 0)
    const overlayOpts = {
      lineWidth: 1 as const,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    };

    const ema9Series = indicators.ema9
      ? chart.addSeries(LineSeries, { ...overlayOpts, color: '#8B7CFF', title: 'EMA 9' }, 0)
      : null;
    const ema21Series = indicators.ema21
      ? chart.addSeries(LineSeries, { ...overlayOpts, color: '#F59E0B', title: 'EMA 21' }, 0)
      : null;
    const ema50Series = indicators.ema50
      ? chart.addSeries(LineSeries, { ...overlayOpts, color: '#38BDF8', title: 'EMA 50' }, 0)
      : null;
    const sma20Series = indicators.sma20
      ? chart.addSeries(LineSeries, { ...overlayOpts, color: '#EC4899', title: 'SMA 20' }, 0)
      : null;

    // Separate Volume Pane
    let volumeSeries: ISeriesApi<'Histogram'> | null = null;
    if (showVolume) {
      const volPane = chart.addPane();
      volPane.setStretchFactor(0.18);
      volumeSeries = volPane.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceLineVisible: false,
        lastValueVisible: true,
      });
    }

    // Separate RSI 14 Pane
    let rsiSeries: ISeriesApi<'Line'> | null = null;
    if (indicators.rsi14) {
      const rsiPane = chart.addPane();
      rsiPane.setStretchFactor(0.2);
      rsiSeries = rsiPane.addSeries(LineSeries, {
        color: '#8B7CFF',
        lineWidth: 2,
        title: 'RSI 14',
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      });
      rsiSeries.createPriceLine({
        price: 70,
        color: 'rgba(255, 92, 112, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '70',
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: 'rgba(32, 201, 151, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '30',
      });
    }

    // Separate MACD Pane
    let macdHistSeries: ISeriesApi<'Histogram'> | null = null;
    let macdLineSeries: ISeriesApi<'Line'> | null = null;
    let macdSignalSeries: ISeriesApi<'Line'> | null = null;
    if (indicators.macd) {
      const macdPane = chart.addPane();
      macdPane.setStretchFactor(0.22);
      macdHistSeries = macdPane.addSeries(HistogramSeries, {
        priceLineVisible: false,
        lastValueVisible: false,
      });
      macdLineSeries = macdPane.addSeries(LineSeries, {
        color: '#8B7CFF',
        lineWidth: 1,
        title: 'MACD',
        priceLineVisible: false,
      });
      macdSignalSeries = macdPane.addSeries(LineSeries, {
        color: '#F59E0B',
        lineWidth: 1,
        title: 'Signal',
        priceLineVisible: false,
      });
    }

    // Allocate main price pane dominant stretch factor
    const mainPane = chart.panes()[0];
    if (mainPane) {
      const oscCount = (showVolume ? 1 : 0) + (indicators.rsi14 ? 1 : 0) + (indicators.macd ? 1 : 0);
      mainPane.setStretchFactor(oscCount === 0 ? 1 : oscCount === 1 ? 0.78 : oscCount === 2 ? 0.62 : 0.5);
    }

    const markersPlugin = createSeriesMarkers(mainSeries, []);

    // Crosshair hover OHLCV readout
    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoveredCandle(null);
        return;
      }
      const targetTime = Number(param.time);
      const match = candlesRef.current.find((c) => c.time === targetTime);
      setHoveredCandle(match ?? null);
    });

    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    volumeSeriesRef.current = volumeSeries;
    ema9SeriesRef.current = ema9Series;
    ema21SeriesRef.current = ema21Series;
    ema50SeriesRef.current = ema50Series;
    sma20SeriesRef.current = sma20Series;
    rsiSeriesRef.current = rsiSeries;
    macdHistSeriesRef.current = macdHistSeries;
    macdLineSeriesRef.current = macdLineSeries;
    macdSignalSeriesRef.current = macdSignalSeries;
    markersPluginRef.current = markersPlugin;
    oraclePriceLineRef.current = null;
    refPriceLineRef.current = null;
    closePriceLineRef.current = null;

    const resizeObserver = new ResizeObserver(() => {
      if (chartContainerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: chartContainerRef.current.clientWidth,
        });
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      markersPlugin.detach();
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ema9SeriesRef.current = null;
      ema21SeriesRef.current = null;
      ema50SeriesRef.current = null;
      sma20SeriesRef.current = null;
      rsiSeriesRef.current = null;
      macdHistSeriesRef.current = null;
      macdLineSeriesRef.current = null;
      macdSignalSeriesRef.current = null;
      markersPluginRef.current = null;
      oraclePriceLineRef.current = null;
      refPriceLineRef.current = null;
      closePriceLineRef.current = null;
    };
  }, [
    assetSymbol,
    chartType,
    showVolume,
    indicators.ema9,
    indicators.ema21,
    indicators.ema50,
    indicators.sma20,
    indicators.rsi14,
    indicators.macd,
    settings.showGrid,
    settings.autoScale,
    settings.logScale,
    crosshairMode,
    timeframe,
    priceDecimals,
    minPriceMove,
    chartHeight,
  ]);

  // Populate historical OHLCV + Volume + Indicator datasets whenever candles or series rebuild
  useEffect(() => {
    if (!chartRef.current || !mainSeriesRef.current || assetSymbol === 'EVENT') return;
    if (candles.length === 0) return;

    if (chartType === 'candlestick') {
      (mainSeriesRef.current as ISeriesApi<'Candlestick'>).setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );
    } else {
      (mainSeriesRef.current as ISeriesApi<'Line'> | ISeriesApi<'Area'>).setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        })),
      );
    }

    if (volumeSeriesRef.current) {
      volumeSeriesRef.current.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? 'rgba(32, 201, 151, 0.55)' : 'rgba(255, 92, 112, 0.55)',
        })),
      );
    }

    if (ema9SeriesRef.current) {
      ema9SeriesRef.current.setData(
        calculateEMA(candles, 9).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })),
      );
    }
    if (ema21SeriesRef.current) {
      ema21SeriesRef.current.setData(
        calculateEMA(candles, 21).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })),
      );
    }
    if (ema50SeriesRef.current) {
      ema50SeriesRef.current.setData(
        calculateEMA(candles, 50).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })),
      );
    }
    if (sma20SeriesRef.current) {
      sma20SeriesRef.current.setData(
        calculateSMA(candles, 20).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })),
      );
    }
    if (rsiSeriesRef.current) {
      rsiSeriesRef.current.setData(
        calculateRSI(candles, 14).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })),
      );
    }
    if (macdHistSeriesRef.current && macdLineSeriesRef.current && macdSignalSeriesRef.current) {
      const macdData = calculateMACD(candles, 12, 26, 9);
      macdHistSeriesRef.current.setData(
        macdData.map((p) => ({
          time: p.time as UTCTimestamp,
          value: p.histogram,
          color: p.histogram >= 0 ? 'rgba(32, 201, 151, 0.6)' : 'rgba(255, 92, 112, 0.6)',
        })),
      );
      macdLineSeriesRef.current.setData(
        macdData.map((p) => ({ time: p.time as UTCTimestamp, value: p.macd })),
      );
      macdSignalSeriesRef.current.setData(
        macdData.map((p) => ({ time: p.time as UTCTimestamp, value: p.signal })),
      );
    }

    // Prediction Market Opening & Closing Markers
    if (markersPluginRef.current) {
      if (settings.showMarketOverlay) {
        const times = candles.map((c) => c.time);
        const markers: SeriesMarker<Time>[] = [];
        const openSec = Math.floor(market.openedAt / 1000);
        const closeSec = Math.floor((market.resolvedAt ?? market.closesAt) / 1000);

        const openSnap = findNearestCandleTime(times, openSec);
        if (openSnap !== null) {
          markers.push({
            time: openSnap as UTCTimestamp,
            position: 'belowBar',
            color: '#8B7CFF',
            shape: 'arrowUp',
            text: 'Open',
          });
        }
        const closeSnap = findNearestCandleTime(times, closeSec);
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
        markersPluginRef.current.setMarkers(markers);
      } else {
        markersPluginRef.current.setMarkers([]);
      }
    }

    chartRef.current.timeScale().fitContent();
  }, [
    candles,
    assetSymbol,
    chartType,
    showVolume,
    indicators,
    settings.showMarketOverlay,
    market.openedAt,
    market.closesAt,
    market.resolvedAt,
    market.status,
  ]);

  // Sync Prediction Market Overlay Price Lines (Reference, Pyth Oracle, Resolved Close)
  useEffect(() => {
    const series = mainSeriesRef.current;
    if (!series || assetSymbol === 'EVENT') return;

    if (refPriceLineRef.current) {
      series.removePriceLine(refPriceLineRef.current);
      refPriceLineRef.current = null;
    }
    if (oraclePriceLineRef.current) {
      series.removePriceLine(oraclePriceLineRef.current);
      oraclePriceLineRef.current = null;
    }
    if (closePriceLineRef.current) {
      series.removePriceLine(closePriceLineRef.current);
      closePriceLineRef.current = null;
    }

    if (!settings.showMarketOverlay) return;

    if (market.openPrice !== null) {
      refPriceLineRef.current = series.createPriceLine({
        price: market.openPrice,
        color: '#8B7CFF',
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `Ref ${formatPrice(market.openPrice, assetSymbol)}`,
      });
    }

    if (liveOraclePrice) {
      oraclePriceLineRef.current = series.createPriceLine({
        price: liveOraclePrice.price,
        color: liveOraclePrice.isStale ? '#F59E0B' : '#20C997',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: liveOraclePrice.isStale ? 'Oracle (Stale)' : 'Pyth Oracle',
      });
    }

    if (market.status === 'RESOLVED' && market.closePrice !== null) {
      closePriceLineRef.current = series.createPriceLine({
        price: market.closePrice,
        color: market.outcome === 'DOWN' ? '#FF5C70' : '#20C997',
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: `Settled ${formatPrice(market.closePrice, assetSymbol)}`,
      });
    }
  }, [
    assetSymbol,
    chartType,
    settings.showMarketOverlay,
    market.openPrice,
    market.closePrice,
    market.status,
    market.outcome,
    liveOraclePrice,
  ]);

  // Incremental real-time exchange candle updates (NO full dataset replacement)
  useEffect(() => {
    if (assetSymbol === 'EVENT') return;
    return subscribeKlineUpdates((update) => {
      if (update.assetSymbol !== assetSymbol || update.timeframe !== timeframe) return;
      const incoming = update.candle;

      const arr = candlesRef.current;
      const last = arr[arr.length - 1];
      if (!last || incoming.time > last.time) {
        arr.push(incoming);
        if (arr.length > 500) arr.shift();
      } else if (incoming.time === last.time) {
        arr[arr.length - 1] = incoming;
      } else {
        return;
      }

      if (update.ticker24h) {
        setTicker24h(update.ticker24h);
      }
      setDataSource(update.source);
      setFetchedAt(update.serverTime);

      const mainSeries = mainSeriesRef.current;
      if (mainSeries) {
        if (chartType === 'candlestick') {
          (mainSeries as ISeriesApi<'Candlestick'>).update({
            time: incoming.time as UTCTimestamp,
            open: incoming.open,
            high: incoming.high,
            low: incoming.low,
            close: incoming.close,
          });
        } else {
          (mainSeries as ISeriesApi<'Line'> | ISeriesApi<'Area'>).update({
            time: incoming.time as UTCTimestamp,
            value: incoming.close,
          });
        }
      }

      if (volumeSeriesRef.current) {
        volumeSeriesRef.current.update({
          time: incoming.time as UTCTimestamp,
          value: incoming.volume,
          color:
            incoming.close >= incoming.open
              ? 'rgba(32, 201, 151, 0.55)'
              : 'rgba(255, 92, 112, 0.55)',
        });
      }

      if (ema9SeriesRef.current) {
        const ema9 = calculateEMA(arr, 9);
        const latest = ema9[ema9.length - 1];
        if (latest) {
          ema9SeriesRef.current.update({ time: latest.time as UTCTimestamp, value: latest.value });
        }
      }
      if (ema21SeriesRef.current) {
        const ema21 = calculateEMA(arr, 21);
        const latest = ema21[ema21.length - 1];
        if (latest) {
          ema21SeriesRef.current.update({ time: latest.time as UTCTimestamp, value: latest.value });
        }
      }
      if (ema50SeriesRef.current) {
        const ema50 = calculateEMA(arr, 50);
        const latest = ema50[ema50.length - 1];
        if (latest) {
          ema50SeriesRef.current.update({ time: latest.time as UTCTimestamp, value: latest.value });
        }
      }
      if (sma20SeriesRef.current) {
        const sma20 = calculateSMA(arr, 20);
        const latest = sma20[sma20.length - 1];
        if (latest) {
          sma20SeriesRef.current.update({ time: latest.time as UTCTimestamp, value: latest.value });
        }
      }
      if (rsiSeriesRef.current) {
        const rsi = calculateRSI(arr, 14);
        const latest = rsi[rsi.length - 1];
        if (latest) {
          rsiSeriesRef.current.update({ time: latest.time as UTCTimestamp, value: latest.value });
        }
      }
      if (macdHistSeriesRef.current && macdLineSeriesRef.current && macdSignalSeriesRef.current) {
        const macd = calculateMACD(arr, 12, 26, 9);
        const latest = macd[macd.length - 1];
        if (latest) {
          macdHistSeriesRef.current.update({
            time: latest.time as UTCTimestamp,
            value: latest.histogram,
            color:
              latest.histogram >= 0 ? 'rgba(32, 201, 151, 0.6)' : 'rgba(255, 92, 112, 0.6)',
          });
          macdLineSeriesRef.current.update({
            time: latest.time as UTCTimestamp,
            value: latest.macd,
          });
          macdSignalSeriesRef.current.update({
            time: latest.time as UTCTimestamp,
            value: latest.signal,
          });
        }
      }
    });
  }, [assetSymbol, timeframe, chartType, subscribeKlineUpdates]);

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

  const latestCandle = candles[candles.length - 1] ?? null;
  const activeCandle = hoveredCandle ?? latestCandle;
  const candleChangePct =
    activeCandle && activeCandle.open > 0
      ? ((activeCandle.close - activeCandle.open) / activeCandle.open) * 100
      : 0;

  const { upProbability, downProbability, totalPool } = calculateImpliedProbabilities(
    market.upPoolTotal,
    market.downPoolTotal,
  );

  const exchangeLive =
    wsConnected && Boolean(exchangeHealth?.connected) && dataSource !== 'DEMO_FALLBACK';
  const oracleStale = Boolean(liveOraclePrice?.isStale);

  const handleResetZoom = () => {
    if (!chartRef.current) return;
    chartRef.current.priceScale('right').applyOptions({ autoScale: true });
    chartRef.current.timeScale().fitContent();
  };

  const handleRetryOracle = async () => {
    setRetryingOracle(true);
    try {
      await retryOracle();
    } finally {
      setRetryingOracle(false);
    }
  };

  const sourceLabel =
    dataSource === 'BINANCE_SPOT'
      ? 'Binance Spot'
      : dataSource === 'COINBASE_SPOT'
        ? 'Coinbase Spot'
        : 'Demo Fallback';

  return (
    <div
      ref={wrapperRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[#080B14] p-4 sm:p-6 overflow-y-auto'
          : 'space-y-3'
      }
    >
      {/* E. Price Information Header */}
      <div className="rounded-xl border border-white/[0.08] bg-[#0B101D] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AssetIcon asset={assetSymbol} size="md" />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-base font-bold text-[#F5F7FF]">
                  {ticker24h?.pair ?? `${assetSymbol}/USDT`}
                </span>
                <span className="text-[11px] font-mono text-[#8993A8]">
                  · {sourceLabel}
                </span>
              </div>
              <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                <span className="text-xl font-bold text-[#F5F7FF]">
                  {ticker24h
                    ? formatPrice(ticker24h.lastPrice, assetSymbol)
                    : activeCandle
                      ? formatPrice(activeCandle.close, assetSymbol)
                      : '—'}
                </span>
                {ticker24h && (
                  <span
                    className={`text-xs font-semibold ${
                      ticker24h.priceChangePercent24h >= 0
                        ? 'text-[#20C997]'
                        : 'text-[#FF5C70]'
                    }`}
                  >
                    {ticker24h.priceChangePercent24h >= 0 ? '+' : ''}
                    {ticker24h.priceChangePercent24h.toFixed(2)}% (24h)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:items-center gap-4 sm:gap-6 text-xs font-mono tabular-nums">
            <div>
              <span className="block text-[11px] text-[#8993A8]">24h High</span>
              <span className="text-[#F5F7FF]">
                {ticker24h ? formatPrice(ticker24h.high24h, assetSymbol) : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#8993A8]">24h Low</span>
              <span className="text-[#F5F7FF]">
                {ticker24h ? formatPrice(ticker24h.low24h, assetSymbol) : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#8993A8]">24h Vol ({assetSymbol})</span>
              <span className="text-[#F5F7FF]">
                {ticker24h ? formatCompactVolume(ticker24h.volume24h) : '—'}
              </span>
            </div>
            <div className="hidden xl:block text-right">
              <span className="block text-[11px] text-[#8993A8]">Stream Status</span>
              <span className={exchangeLive ? 'text-[#20C997]' : 'text-[#F59E0B]'}>
                {exchangeLive ? 'WS Live' : wsConnected ? 'REST Sync' : 'Reconnecting'}
              </span>
            </div>
            <div className="hidden xl:block text-right">
              <span className="block text-[11px] text-[#8993A8]">Updated</span>
              <span className="text-[#8993A8]">
                {fetchedAt ? formatTimestamp(fetchedAt) : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* F. Pulse Prediction Market Overlay Strip (Strictly separated from Exchange Spot) */}
        <div className="pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
            <span className="text-[#8B7CFF]">
              Ref: {formatPrice(market.openPrice, assetSymbol)}
            </span>
            <span className={oracleStale ? 'text-[#F59E0B]' : 'text-[#20C997]'}>
              Pyth Oracle:{' '}
              {liveOraclePrice
                ? `${formatPrice(liveOraclePrice.price, assetSymbol)}${oracleStale ? ' (Stale)' : ''}`
                : 'Unavailable'}
            </span>
            {market.status === 'RESOLVED' && market.closePrice !== null && (
              <span className="text-[#F5F7FF]">
                Settled: {formatPrice(market.closePrice, assetSymbol)}
              </span>
            )}
            <span className="text-[#8993A8]">
              {market.status === 'OPEN'
                ? `Closes in ${formatCountdown(market.closesAt, serverNow)}`
                : `Status: ${market.status}`}
            </span>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span className="text-[#20C997]">UP {upProbability}%</span>
            <span className="text-[#FF5C70]">DOWN {downProbability}%</span>
            <span className="text-[#8993A8]">Pool {formatCredits(totalPool)} Cr</span>
          </div>
        </div>
      </div>

      {/* Stale Oracle Warning Strip (does NOT block live Binance candlesticks) */}
      {oracleStale && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F59E0B]/25 bg-[#F59E0B]/5 px-3 py-1.5 text-xs">
          <div className="flex items-center gap-2 text-[#F5F7FF]">
            <AlertTriangle className="h-3.5 w-3.5 text-[#F59E0B] shrink-0" />
            <span>
              Exchange candles are streaming via {sourceLabel}; Pyth Hermes settlement oracle is currently stale/unavailable in this environment.
            </span>
          </div>
          <button
            type="button"
            disabled={retryingOracle}
            onClick={() => void handleRetryOracle()}
            className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#111827] px-2 py-0.5 font-mono text-[11px] text-[#F5F7FF] hover:border-white/25 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${retryingOracle ? 'animate-spin' : ''}`} />
            Retry Pyth
          </button>
        </div>
      )}

      {/* C & H. Compact Terminal Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0B101D] px-3 py-2">
        {/* Timeframes */}
        <div
          className="flex items-center gap-0.5 overflow-x-auto"
          role="group"
          aria-label="Chart timeframes"
        >
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.value}
              type="button"
              onClick={() => setTimeframe(tf.value)}
              className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                timeframe === tf.value
                  ? 'bg-[#8B7CFF] text-[#080B14]'
                  : 'text-[#8993A8] hover:bg-white/[0.05] hover:text-[#F5F7FF]'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>

        {/* Chart Types, Indicators, Controls */}
        <div className="flex flex-wrap items-center gap-1.5 relative">
          {/* Chart Type Switch */}
          <div className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#080B14] p-0.5">
            {(
              [
                { value: 'candlestick', label: 'Candles' },
                { value: 'line', label: 'Line' },
                { value: 'area', label: 'Area' },
              ] as const
            ).map((ct) => (
              <button
                key={ct.value}
                type="button"
                onClick={() => setChartType(ct.value)}
                className={`rounded px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                  chartType === ct.value
                    ? 'bg-[#182235] text-[#F5F7FF]'
                    : 'text-[#8993A8] hover:text-[#F5F7FF]'
                }`}
              >
                {ct.label}
              </button>
            ))}
          </div>

          {/* Indicators Popover Trigger */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIndicatorMenuOpen((o) => !o);
                setSettingsMenuOpen(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs cursor-pointer transition-colors ${
                indicatorMenuOpen
                  ? 'border-[#8B7CFF]/50 bg-[#182235] text-[#F5F7FF]'
                  : 'border-white/[0.08] bg-[#080B14] text-[#8993A8] hover:text-[#F5F7FF]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Indicators
            </button>

            {indicatorMenuOpen && (
              <div className="absolute right-0 top-9 z-40 w-56 rounded-xl border border-white/[0.12] bg-[#111827] p-3 shadow-xl space-y-2 text-xs">
                <div className="font-semibold text-[#F5F7FF] pb-1 border-b border-white/[0.08]">
                  Technical Indicators
                </div>
                {(
                  [
                    { key: 'ema9', label: 'EMA 9', color: '#8B7CFF' },
                    { key: 'ema21', label: 'EMA 21', color: '#F59E0B' },
                    { key: 'ema50', label: 'EMA 50', color: '#38BDF8' },
                    { key: 'sma20', label: 'SMA 20', color: '#EC4899' },
                    { key: 'rsi14', label: 'RSI 14 (Pane)', color: '#8B7CFF' },
                    { key: 'macd', label: 'MACD 12/26/9 (Pane)', color: '#20C997' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 py-1 cursor-pointer text-[#F5F7FF]"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.label}
                    </span>
                    <input
                      type="checkbox"
                      checked={indicators[item.key]}
                      onChange={() =>
                        setIndicators((prev) => ({
                          ...prev,
                          [item.key]: !prev[item.key],
                        }))
                      }
                      className="accent-[#8B7CFF]"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Volume Toggle */}
          <button
            type="button"
            onClick={() => setShowVolume((v) => !v)}
            title="Toggle Volume Histogram Pane"
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs cursor-pointer transition-colors ${
              showVolume
                ? 'border-[#20C997]/40 bg-[#20C997]/10 text-[#20C997]'
                : 'border-white/[0.08] bg-[#080B14] text-[#8993A8] hover:text-[#F5F7FF]'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5" />
            Vol
          </button>

          {/* Crosshair Mode Cycle */}
          <button
            type="button"
            onClick={() =>
              setCrosshairMode((m) =>
                m === 'normal' ? 'magnet' : m === 'magnet' ? 'off' : 'normal',
              )
            }
            title="Cycle Crosshair Mode (Normal / Magnet / Hidden)"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs cursor-pointer transition-colors ${
              crosshairMode !== 'off'
                ? 'border-white/[0.08] bg-[#080B14] text-[#F5F7FF]'
                : 'border-white/[0.06] bg-[#080B14] text-[#8993A8]'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span className="hidden sm:inline capitalize">{crosshairMode}</span>
          </button>

          {/* Reset Zoom */}
          <button
            type="button"
            onClick={handleResetZoom}
            title="Reset Zoom & Fit Content"
            aria-label="Reset Zoom"
            className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#080B14] px-2 py-1 text-xs text-[#8993A8] hover:text-[#F5F7FF] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          {/* Chart Settings Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setSettingsMenuOpen((o) => !o);
                setIndicatorMenuOpen(false);
              }}
              aria-label="Chart settings"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs cursor-pointer ${
                settingsMenuOpen
                  ? 'border-[#8B7CFF]/50 bg-[#182235] text-[#F5F7FF]'
                  : 'border-white/[0.08] bg-[#080B14] text-[#8993A8] hover:text-[#F5F7FF]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>

            {settingsMenuOpen && (
              <div className="absolute right-0 top-9 z-40 w-56 rounded-xl border border-white/[0.12] bg-[#111827] p-3 shadow-xl space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#F5F7FF] pb-1 border-b border-white/[0.08]">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Chart Settings
                </div>
                {(
                  [
                    { key: 'showMarketOverlay', label: 'Prediction Overlay Lines' },
                    { key: 'showGrid', label: 'Grid Lines' },
                    { key: 'autoScale', label: 'Auto Price Scale' },
                    { key: 'logScale', label: 'Logarithmic Price Scale' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 py-1 cursor-pointer text-[#F5F7FF]"
                  >
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={settings[item.key]}
                      onChange={() =>
                        setSettings((prev) => ({
                          ...prev,
                          [item.key]: !prev[item.key],
                        }))
                      }
                      className="accent-[#8B7CFF]"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Chart'}
            className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#080B14] px-2 py-1 text-xs text-[#8993A8] hover:text-[#F5F7FF] cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Active Candle OHLCV & Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] font-mono tabular-nums">
        {activeCandle ? (
          <div className="flex flex-wrap items-center gap-3 text-[#8993A8]">
            <span>{formatTimestamp(activeCandle.time * 1000)}</span>
            <span>
              O <span className="text-[#F5F7FF]">{formatPrice(activeCandle.open, assetSymbol)}</span>
            </span>
            <span>
              H <span className="text-[#20C997]">{formatPrice(activeCandle.high, assetSymbol)}</span>
            </span>
            <span>
              L <span className="text-[#FF5C70]">{formatPrice(activeCandle.low, assetSymbol)}</span>
            </span>
            <span>
              C{' '}
              <span
                className={
                  activeCandle.close >= activeCandle.open ? 'text-[#20C997]' : 'text-[#FF5C70]'
                }
              >
                {formatPrice(activeCandle.close, assetSymbol)}
              </span>
            </span>
            <span className={candleChangePct >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'}>
              ({candleChangePct >= 0 ? '+' : ''}
              {candleChangePct.toFixed(2)}%)
            </span>
            <span>
              V <span className="text-[#F5F7FF]">{formatCompactVolume(activeCandle.volume)}</span>
            </span>
          </div>
        ) : (
          <span className="text-[#8993A8]">Loading OHLCV bar telemetry...</span>
        )}

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {indicators.ema9 && <span className="text-[#8B7CFF]">EMA9</span>}
          {indicators.ema21 && <span className="text-[#F59E0B]">EMA21</span>}
          {indicators.ema50 && <span className="text-[#38BDF8]">EMA50</span>}
          {indicators.sma20 && <span className="text-[#EC4899]">SMA20</span>}
          {indicators.rsi14 && <span className="text-[#8B7CFF]">RSI14</span>}
          {indicators.macd && <span className="text-[#20C997]">MACD</span>}
        </div>
      </div>

      {/* Multi-Pane TradingView Lightweight Charts Container */}
      <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#080B14] flex-1">
        <div ref={chartContainerRef} className="w-full" style={{ height: `${chartHeight}px` }} />

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#080B14]/85 text-xs text-[#8993A8]">
            Loading {timeframe} historical OHLCV candles from {sourceLabel}...
          </div>
        )}

        {loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#080B14]/95 p-4 text-center">
            <p className="text-xs text-[#FF5C70]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadHistoricalCandles()}
              className="rounded-md border border-white/[0.1] bg-[#111827] px-3 py-1.5 text-xs text-[#F5F7FF] hover:border-white/25 cursor-pointer"
            >
              Retry Candles Load
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
