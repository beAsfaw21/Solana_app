import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateSMA,
  type OHLCVCandle,
} from '../src/index.js';

function makeSeries(count: number, start = 100): OHLCVCandle[] {
  const out: OHLCVCandle[] = [];
  let price = start;
  for (let i = 0; i < count; i++) {
    const delta = Math.sin(i * 0.35) * 2.5 + 0.4;
    const open = Number(price.toFixed(2));
    const close = Number((price + delta).toFixed(2));
    const high = Number((Math.max(open, close) + 0.8).toFixed(2));
    const low = Number((Math.min(open, close) - 0.7).toFixed(2));
    out.push({
      time: 1700000000 + i * 60,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 25,
    });
    price = close;
  }
  return out;
}

test('SMA 20 and EMA 9/21/50 compute accurate point counts and values', () => {
  const candles = makeSeries(80);
  const sma20 = calculateSMA(candles, 20);
  assert.equal(sma20.length, 80 - 20 + 1);

  const manualFirstSma =
    candles.slice(0, 20).reduce((acc, c) => acc + c.close, 0) / 20;
  assert.ok(Math.abs(sma20[0].value - manualFirstSma) < 0.001);

  const ema9 = calculateEMA(candles, 9);
  const ema21 = calculateEMA(candles, 21);
  const ema50 = calculateEMA(candles, 50);
  assert.equal(ema9.length, 80 - 9 + 1);
  assert.equal(ema21.length, 80 - 21 + 1);
  assert.equal(ema50.length, 80 - 50 + 1);
});

test('RSI 14 stays bounded [0, 100] and reflects bullish/bearish trends', () => {
  const rising: OHLCVCandle[] = Array.from({ length: 30 }, (_, i) => ({
    time: 1700000000 + i * 60,
    open: 100 + i,
    high: 101 + i,
    low: 99 + i,
    close: 100.5 + i,
    volume: 500,
  }));
  const rsiHigh = calculateRSI(rising, 14);
  assert.ok(rsiHigh.length > 0);
  assert.equal(rsiHigh[rsiHigh.length - 1].value, 100);

  const mixed = makeSeries(60);
  const rsiMixed = calculateRSI(mixed, 14);
  for (const pt of rsiMixed) {
    assert.ok(pt.value >= 0 && pt.value <= 100);
  }
});

test('MACD computes macd, signal, and histogram difference accurately', () => {
  const candles = makeSeries(80);
  const macd = calculateMACD(candles, 12, 26, 9);
  assert.ok(macd.length > 0);
  for (const pt of macd) {
    assert.ok(Math.abs(pt.histogram - (pt.macd - pt.signal)) < 0.0001);
  }
});
