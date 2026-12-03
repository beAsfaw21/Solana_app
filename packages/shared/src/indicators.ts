import type { OHLCVCandle } from './types.js';

export interface IndicatorPoint {
  time: number;
  value: number;
}

export interface MACDPoint {
  time: number;
  macd: number;
  signal: number;
  histogram: number;
}

export function calculateSMA(candles: OHLCVCandle[], period: number): IndicatorPoint[] {
  if (period < 1 || candles.length < period) return [];
  const result: IndicatorPoint[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) {
      sum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      result.push({
        time: candles[i].time,
        value: Number((sum / period).toFixed(6)),
      });
    }
  }
  return result;
}

export function calculateEMA(candles: OHLCVCandle[], period: number): IndicatorPoint[] {
  if (period < 1 || candles.length < period) return [];
  const k = 2 / (period + 1);
  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += candles[i].close;
  }
  let ema = seedSum / period;
  const result: IndicatorPoint[] = [
    { time: candles[period - 1].time, value: Number(ema.toFixed(6)) },
  ];
  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    result.push({
      time: candles[i].time,
      value: Number(ema.toFixed(6)),
    });
  }
  return result;
}

export function calculateRSI(candles: OHLCVCandle[], period = 14): IndicatorPoint[] {
  if (period < 1 || candles.length <= period) return [];
  let gainSum = 0;
  let lossSum = 0;

  for (let i = 1; i <= period; i++) {
    const change = candles[i].close - candles[i - 1].close;
    if (change >= 0) gainSum += change;
    else lossSum += Math.abs(change);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const toRsi = (g: number, l: number) => {
    if (l === 0) return g === 0 ? 50 : 100;
    const rs = g / l;
    return Number((100 - 100 / (1 + rs)).toFixed(2));
  };

  const result: IndicatorPoint[] = [
    { time: candles[period].time, value: toRsi(avgGain, avgLoss) },
  ];

  for (let i = period + 1; i < candles.length; i++) {
    const change = candles[i].close - candles[i - 1].close;
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result.push({
      time: candles[i].time,
      value: toRsi(avgGain, avgLoss),
    });
  }

  return result;
}

function emaFromValues(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period || period < 1) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let ema = sum / period;
  out[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function calculateMACD(
  candles: OHLCVCandle[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MACDPoint[] {
  if (candles.length < slowPeriod + signalPeriod) return [];
  const closes = candles.map((c) => c.close);
  const fastEma = emaFromValues(closes, fastPeriod);
  const slowEma = emaFromValues(closes, slowPeriod);

  const macdLine: Array<{ index: number; value: number }> = [];
  for (let i = 0; i < candles.length; i++) {
    const f = fastEma[i];
    const s = slowEma[i];
    if (f !== null && s !== null) {
      macdLine.push({ index: i, value: f - s });
    }
  }

  if (macdLine.length < signalPeriod) return [];
  const signalEma = emaFromValues(
    macdLine.map((m) => m.value),
    signalPeriod,
  );

  const out: MACDPoint[] = [];
  for (let j = 0; j < macdLine.length; j++) {
    const sig = signalEma[j];
    if (sig === null) continue;
    const macdVal = macdLine[j].value;
    const candleIdx = macdLine[j].index;
    out.push({
      time: candles[candleIdx].time,
      macd: Number(macdVal.toFixed(6)),
      signal: Number(sig.toFixed(6)),
      histogram: Number((macdVal - sig).toFixed(6)),
    });
  }

  return out;
}
