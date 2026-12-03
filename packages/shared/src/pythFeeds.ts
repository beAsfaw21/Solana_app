import type { AssetSymbol } from './types.js';

export interface PythFeedDefinition {
  symbol: Exclude<AssetSymbol, 'EVENT'>;
  pair: string;
  name: string;
  feedId: string;
  decimals: number;
}

export const PYTH_FEEDS: Record<Exclude<AssetSymbol, 'EVENT'>, PythFeedDefinition> = {
  SOL: {
    symbol: 'SOL',
    pair: 'SOL/USD',
    name: 'Solana',
    feedId: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
    decimals: 2,
  },
  BTC: {
    symbol: 'BTC',
    pair: 'BTC/USD',
    name: 'Bitcoin',
    feedId: '0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
    decimals: 2,
  },
  ETH: {
    symbol: 'ETH',
    pair: 'ETH/USD',
    name: 'Ethereum',
    feedId: '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace',
    decimals: 2,
  },
  JUP: {
    symbol: 'JUP',
    pair: 'JUP/USD',
    name: 'Jupiter',
    feedId: '0x0a0408d619e9380abad35060f9192039ed5042fa6f82301d0e48bb52be830996',
    decimals: 4,
  },
};

export const PYTH_FEED_LIST = Object.values(PYTH_FEEDS);

export function getFeedByHexId(feedId: string): PythFeedDefinition | undefined {
  const normalized = feedId.startsWith('0x') ? feedId.toLowerCase() : `0x${feedId.toLowerCase()}`;
  return PYTH_FEED_LIST.find((f) => f.feedId.toLowerCase() === normalized);
}
