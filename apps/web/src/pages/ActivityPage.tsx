import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import type { ActivityEventType } from '@pulse/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { usePulse } from '@/contexts/PulseContext';
import { devnetExplorerTxUrl, formatCredits, formatTimestamp, shortenAddress } from '@/lib/utils';

const EVENT_FILTERS: Array<{ value: 'ALL' | ActivityEventType; label: string }> = [
  { value: 'ALL', label: 'All Events' },
  { value: 'POSITION_PLACED', label: 'Participations' },
  { value: 'MARKET_CREATED', label: 'Market Created' },
  { value: 'MARKET_LOCKED', label: 'Market Locked' },
  { value: 'MARKET_RESOLVED', label: 'Resolved' },
  { value: 'REFUND_ISSUED', label: 'Refunds' },
];

export function ActivityPage() {
  const { activities, loading, error, refreshAll } = usePulse();
  const [filter, setFilter] = useState<'ALL' | ActivityEventType>('ALL');

  const visible = useMemo(() => {
    if (filter === 'ALL') return activities;
    return activities.filter((a) => a.type === filter);
  }, [activities, filter]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-6 pulse-page-enter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F7FF]">
            Protocol Activity
          </h1>
          <p className="text-sm text-[#8993A8]">
            Audit stream of market creations, participations, lock transitions, and resolutions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#182235] p-1 border border-white/[0.06]">
          {EVENT_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                filter === f.value
                  ? 'bg-[#111827] text-[#F5F7FF]'
                  : 'text-[#8993A8] hover:text-[#F5F7FF]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <Card className="p-6 border-[#FF5C70]/30 flex items-center justify-between gap-4">
          <p className="text-sm text-[#FF5C70]">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void refreshAll()}>
            Retry
          </Button>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Event Ledger ({visible.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-10 rounded-lg" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#8993A8]">
              No protocol events match this filter yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#8993A8]">
                    <th className="py-3 pr-4 font-medium">Event</th>
                    <th className="py-3 px-4 font-medium">Market</th>
                    <th className="py-3 px-4 font-medium">Actor</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium">Details</th>
                    <th className="py-3 px-4 font-medium">Origin</th>
                    <th className="py-3 px-4 font-medium">Tx Ref</th>
                    <th className="py-3 pl-4 font-medium text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {visible.map((ev) => (
                    <tr key={ev.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 pr-4 font-mono whitespace-nowrap">
                        <span
                          className={
                            ev.outcome === 'UP' || ev.side === 'UP'
                              ? 'text-[#20C997]'
                              : ev.outcome === 'DOWN' || ev.side === 'DOWN'
                                ? 'text-[#FF5C70]'
                                : 'text-[#8B7CFF]'
                          }
                        >
                          {ev.type.replaceAll('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 max-w-xs truncate">
                        <Link
                          to={`/markets/${ev.marketId}`}
                          className="text-[#F5F7FF] hover:text-[#8B7CFF]"
                        >
                          {ev.marketQuestion}
                        </Link>
                      </td>
                      <td className="py-3 px-4 font-mono text-[#8993A8]">
                        {shortenAddress(ev.walletAddress, 4)}
                      </td>
                      <td className="py-3 px-4 font-mono text-right tabular-nums text-[#F5F7FF]">
                        {ev.amount !== null ? `${formatCredits(ev.amount)}` : '—'}
                      </td>
                      <td className="py-3 px-4 text-[#8993A8] max-w-sm truncate">{ev.note}</td>
                      <td className="py-3 px-4 font-mono text-[#8993A8] whitespace-nowrap">
                        {ev.dataOrigin === 'SEEDED_DEMO' ? 'Seeded Demo' : 'Live Round'}
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        {ev.txSignature ? (
                          <a
                            href={devnetExplorerTxUrl(ev.txSignature)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#8B7CFF] hover:underline"
                          >
                            {shortenAddress(ev.txSignature, 4)}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-[#8993A8]">Off-chain</span>
                        )}
                      </td>
                      <td className="py-3 pl-4 font-mono text-right text-[#8993A8] whitespace-nowrap">
                        {formatTimestamp(ev.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
