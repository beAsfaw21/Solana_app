import { z } from 'zod';

export const solanaAddressSchema = z
  .string()
  .trim()
  .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'Invalid Solana public key');

export const authNonceSchema = z.object({
  walletAddress: solanaAddressSchema,
});

export const authVerifySchema = z.object({
  walletAddress: solanaAddressSchema,
  nonce: z.string().min(8).max(128),
  signature: z.string().min(32).max(256),
});

export const participateSchema = z.object({
  side: z.enum(['UP', 'DOWN']),
  amount: z
    .number()
    .finite()
    .min(1, 'Minimum participation is 1 credit')
    .max(50_000, 'Maximum single participation is 50,000 credits'),
  idempotencyKey: z.string().trim().min(8).max(128),
});

export const createMarketSchema = z.object({
  question: z.string().trim().min(10).max(180),
  description: z.string().trim().min(10).max(600),
  category: z.enum(['CRYPTO_PRICE', 'EVENT_BINARY', 'MACRO']),
  marketType: z.enum(['UP_DOWN', 'BINARY_EVENT']),
  assetSymbol: z.enum(['SOL', 'BTC', 'ETH', 'JUP', 'EVENT']),
  durationSeconds: z
    .number()
    .int()
    .min(60, 'Minimum market duration is 60 seconds')
    .max(7 * 24 * 3600, 'Maximum duration is 7 days'),
  resolutionMethodology: z.string().trim().min(10).max(400),
});

export const resolveMarketSchema = z.object({
  outcome: z.enum(['UP', 'DOWN', 'TIE_REFUND', 'CANCELLED']).optional(),
  overridePrice: z.number().positive().optional(),
  reason: z.string().trim().max(240).optional(),
});

export const preferencesSchema = z.object({
  defaultStake: z.number().min(1).max(10_000).optional(),
  staleAlerts: z.boolean().optional(),
  currency: z.enum(['USDC_SIM', 'USD']).optional(),
  compactMode: z.boolean().optional(),
});

export const faucetSchema = z.object({
  amount: z.number().min(10).max(5_000).default(1000),
});

export const klineSubscribeSchema = z.object({
  assetSymbol: z.enum(['SOL', 'BTC', 'ETH', 'JUP']),
  timeframe: z.enum(['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w']),
});
