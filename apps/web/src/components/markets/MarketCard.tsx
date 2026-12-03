import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { calculateImpliedProbabilities, type Market, type PricePoint } from '@pulse/shared';
import { formatCountdown, formatCredits, formatPrice } from '@/lib/utils';

interface MarketCardProps {
  market: Market;
  livePrice?: PricePoint;
  serverNow: number;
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

export function MarketCard({ market, livePrice, serverNow }: MarketCardProps) {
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

  return (
    <Link
      to={`/markets/${market.id}`}
      className="group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111827] p-5 transition-colors duration-150 hover:border-[#8B7CFF]/45 hover:bg-[#141D2F]"
    >
      <div className="space-y-3">
        {/* Zero-pill unboxed metadata with typographic separators */}
        <div className="flex items-center justify-between gap-2 text-xs text-[#8993A8]">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="font-semibold text-[#F5F7FF]">{market.assetSymbol}</span>
            <span aria-hidden="true">·</span>
            <span>{market.durationLabel}</span>
            <span aria-hidden="true">·</span>
            <span className={getStatusTextClass(market.status)}>{market.status}</span>
          </div>
          <span className="font-mono tabular-nums shrink-0 text-[#F5F7FF]">{countdown}</span>
        </div>

        <h3 className="font-display text-base font-semibold leading-snug text-[#F5F7FF] group-hover:text-white">
          {market.question}
        </h3>

        <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
          <div>
            <span className="text-[#8993A8] block">Reference</span>
            <span className="font-mono text-sm text-[#F5F7FF] tabular-nums">
              {market.assetSymbol === 'EVENT'
                ? 'Binary Event'
                : formatPrice(market.openPrice, market.assetSymbol)}
            </span>
          </div>
          <div className="text-right">
            <span className="text-[#8993A8] block">
              {market.status === 'RESOLVED' ? 'Settled' : 'Spot / Oracle'}
            </span>
            <span className="font-mono text-sm text-[#F5F7FF] tabular-nums">
              {market.status === 'RESOLVED' && market.closePrice !== null
                ? formatPrice(market.closePrice, market.assetSymbol)
                : livePrice
                  ? formatPrice(livePrice.price, market.assetSymbol)
                  : market.assetSymbol === 'EVENT'
                    ? 'Consensus'
                    : '—'}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 space-y-2.5 pt-4 border-t border-white/[0.06]">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
          <span className="text-[#20C997]">UP {upProbability}%</span>
          <span className="text-[#FF5C70]">DOWN {downProbability}%</span>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#182235] flex">
          <div
            className="h-full bg-[#20C997] transition-all duration-150"
            style={{ width: `${upProbability}%` }}
          />
          <div
            className="h-full bg-[#FF5C70] transition-all duration-150"
            style={{ width: `${downProbability}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-xs text-[#8993A8] pt-1">
          <span className="font-mono tabular-nums">
            Pool: {formatCredits(totalPool)} · {market.participantCount} entries
          </span>
          <span className="inline-flex items-center gap-1 text-[#8B7CFF] font-medium">
            Inspect <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </Link>
  );
}
