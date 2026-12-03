import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { calculateImpliedProbabilities, type Market, type PricePoint } from '@pulse/shared';
import { AssetIcon } from '@/components/ui/AssetIcon';
import { formatCountdown, formatCredits, formatPrice } from '@/lib/utils';

interface MarketCardProps {
  market: Market;
  livePrice?: PricePoint;
  serverNow: number;
  compact?: boolean;
}

function getStatusTextClass(status: Market['status']): string {
  switch (status) {
    case 'OPEN':
      return 'text-[#20C997]';
    case 'LOCKED':
    case 'RESOLVING':
      return 'text-[#8B7CFF]';
    case 'RESOLVED':
      return 'text-[#F5F7FF]';
    case 'DISPUTED':
    case 'CANCELLED':
      return 'text-[#FF5C70]';
    case 'REFUNDED':
    default:
      return 'text-[#8993A8]';
  }
}

export function MarketCard({ market, livePrice, serverNow, compact = false }: MarketCardProps) {
  const { upProbability, downProbability, totalPool } = calculateImpliedProbabilities(
    market.upPoolTotal,
    market.downPoolTotal,
  );

  const isActiveWindow = market.status === 'OPEN';
  const countdown = isActiveWindow
    ? formatCountdown(market.closesAt, serverNow)
    : market.outcome
      ? `Result: ${market.outcome}`
      : market.status;

  const spotOrSettled =
    market.status === 'RESOLVED' && market.closePrice !== null
      ? market.closePrice
      : livePrice?.price ?? null;

  const hasPriceDelta =
    market.assetSymbol !== 'EVENT' &&
    market.openPrice !== null &&
    market.openPrice > 0 &&
    spotOrSettled !== null;

  const deltaValue = hasPriceDelta ? spotOrSettled! - market.openPrice! : 0;
  const deltaPct = hasPriceDelta ? (deltaValue / market.openPrice!) * 100 : 0;
  const decimals = market.assetSymbol === 'JUP' ? 4 : 2;

  return (
    <Link
      to={`/markets/${market.id}`}
      className={`group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111827] ${
        compact ? 'p-4' : 'p-5'
      } transition-all duration-150 hover:border-[#8B7CFF]/50 hover:bg-[#141D2F] hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7CFF]`}
    >
      <div className="space-y-3">
        {/* Header Metadata Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <AssetIcon asset={market.assetSymbol} size="sm" />
            <div className="flex items-center gap-1.5 text-xs text-[#8993A8] min-w-0 truncate">
              <span className="font-semibold text-[#F5F7FF]">{market.assetSymbol}</span>
              <span aria-hidden="true">·</span>
              <span>{market.durationLabel}</span>
              <span aria-hidden="true">·</span>
              <span className={getStatusTextClass(market.status)}>{market.status}</span>
              {market.dataOrigin === 'SEEDED_DEMO' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Demo</span>
                </>
              )}
            </div>
          </div>

          <span className="font-mono text-xs tabular-nums shrink-0 text-[#F5F7FF]">
            {countdown}
          </span>
        </div>

        <h3 className="font-display text-base font-semibold leading-snug text-[#F5F7FF] group-hover:text-white line-clamp-2">
          {market.question}
        </h3>

        {/* Price & Movement Row */}
        <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
          <div>
            <span className="text-[#8993A8] block">Reference</span>
            <span className="font-mono text-sm text-[#F5F7FF] tabular-nums">
              {market.assetSymbol === 'EVENT'
                ? 'Binary'
                : formatPrice(market.openPrice, market.assetSymbol)}
            </span>
          </div>

          <div>
            <span className="text-[#8993A8] block">
              {market.status === 'RESOLVED' ? 'Settled' : 'Current'}
            </span>
            <span className="font-mono text-sm text-[#F5F7FF] tabular-nums">
              {market.assetSymbol === 'EVENT'
                ? 'Consensus'
                : formatPrice(spotOrSettled, market.assetSymbol)}
            </span>
          </div>

          <div className="text-right">
            <span className="text-[#8993A8] block">Movement</span>
            {hasPriceDelta ? (
              <span
                className={`font-mono text-xs font-medium tabular-nums ${
                  deltaValue >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'
                }`}
              >
                {deltaValue >= 0 ? '+' : ''}
                {deltaValue.toFixed(decimals)} ({deltaPct >= 0 ? '+' : ''}
                {deltaPct.toFixed(2)}%)
              </span>
            ) : (
              <span className="font-mono text-xs text-[#8993A8]">—</span>
            )}
          </div>
        </div>
      </div>

      {/* Implied Probabilities & Pool Volume */}
      <div className="mt-4 space-y-2.5 pt-3.5 border-t border-white/[0.06]">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
          <span className="text-[#20C997]">UP {upProbability}%</span>
          <span className="text-[#FF5C70]">DOWN {downProbability}%</span>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#182235] flex">
          <div
            className="h-full bg-[#20C997] transition-all duration-200"
            style={{ width: `${upProbability}%` }}
          />
          <div
            className="h-full bg-[#FF5C70] transition-all duration-200"
            style={{ width: `${downProbability}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-xs text-[#8993A8] pt-0.5">
          <span className="font-mono tabular-nums">
            Vol: {formatCredits(totalPool)} Cr · {market.participantCount}
          </span>
          <span className="inline-flex items-center gap-1 text-[#8B7CFF] font-medium">
            Trade <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </span>
        </div>
      </div>
    </Link>
  );
}
