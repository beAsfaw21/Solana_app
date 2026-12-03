import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Coins, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PortfolioAnalyticsCharts } from '@/components/charts/PortfolioAnalyticsCharts';
import { usePulse } from '@/contexts/PulseContext';
import { formatCredits, formatSignedCredits, formatTimestamp } from '@/lib/utils';

interface LedgerTransaction {
  id: string;
  type: 'PARTICIPATION' | 'WIN_PAYOUT' | 'REFUND';
  marketId: string;
  marketQuestion: string;
  side: 'UP' | 'DOWN';
  amountDelta: number;
  timestamp: number;
}

export function PortfolioPage() {
  const { session, profile, positions, setAuthModalOpen, requestFaucet } = usePulse();
  const [faucetLoading, setFaucetLoading] = useState(false);

  const activePositions = useMemo(
    () => positions.filter((p) => p.status === 'ACTIVE'),
    [positions],
  );
  const winningPositions = useMemo(
    () => positions.filter((p) => p.status === 'WON'),
    [positions],
  );
  const losingPositions = useMemo(
    () => positions.filter((p) => p.status === 'LOST'),
    [positions],
  );
  const settledPositions = useMemo(
    () => positions.filter((p) => p.status !== 'ACTIVE'),
    [positions],
  );

  const recentTransactions = useMemo<LedgerTransaction[]>(() => {
    const entries: LedgerTransaction[] = [];
    for (const p of positions) {
      entries.push({
        id: `${p.id}-placed`,
        type: 'PARTICIPATION',
        marketId: p.marketId,
        marketQuestion: p.marketQuestion,
        side: p.side,
        amountDelta: -p.amount,
        timestamp: p.placedAt,
      });
      if (p.status === 'WON' && p.payoutAmount > 0 && p.settledAt) {
        entries.push({
          id: `${p.id}-payout`,
          type: 'WIN_PAYOUT',
          marketId: p.marketId,
          marketQuestion: p.marketQuestion,
          side: p.side,
          amountDelta: p.payoutAmount,
          timestamp: p.settledAt,
        });
      } else if (p.status === 'REFUNDED' && p.payoutAmount > 0 && p.settledAt) {
        entries.push({
          id: `${p.id}-refund`,
          type: 'REFUND',
          marketId: p.marketId,
          marketQuestion: p.marketQuestion,
          side: p.side,
          amountDelta: p.payoutAmount,
          timestamp: p.settledAt,
        });
      }
    }
    return entries.sort((a, b) => b.timestamp - a.timestamp);
  }, [positions]);

  if (!session || !profile) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-8 pulse-page-enter">
        <Card className="mx-auto max-w-lg p-8 text-center space-y-4">
          <Wallet className="mx-auto h-8 w-8 text-[#8B7CFF]" />
          <h1 className="font-display text-2xl font-bold text-[#F5F7FF]">
            Connect Wallet to View Portfolio
          </h1>
          <p className="text-sm text-[#8993A8]">
            Authenticate with a Solana wallet or ephemeral Devnet keypair to manage simulated credits, active positions, recent transactions, and realized P&amp;L analytics.
          </p>
          <Button onClick={() => setAuthModalOpen(true)}>Connect Wallet</Button>
        </Card>
      </div>
    );
  }

  const activeExposure = activePositions.reduce((acc, p) => acc + p.amount, 0);
  const totalPortfolioValue = Number((profile.simulatedBalance + activeExposure).toFixed(2));
  const realizedPnl = settledPositions.reduce((acc, p) => acc + p.realizedPnl, 0);
  const settledCount = profile.winCount + profile.lossCount;
  const winRate = settledCount > 0 ? Math.round((profile.winCount / settledCount) * 100) : 0;

  const handleFaucet = async () => {
    setFaucetLoading(true);
    try {
      await requestFaucet(1000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Faucet top-up failed');
    } finally {
      setFaucetLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 space-y-8 pulse-page-enter">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F7FF]">
            Portfolio &amp; Performance
          </h1>
          <p className="text-sm text-[#8993A8]">
            Simulated balance, active market exposure, winning and losing settlements, and transaction history.
          </p>
        </div>

        <Button
          variant="secondary"
          disabled={faucetLoading}
          onClick={() => void handleFaucet()}
        >
          <Coins className="h-4 w-4 text-[#20C997]" />
          {faucetLoading ? 'Crediting...' : 'Claim +1,000 Credits'}
        </Button>
      </div>

      {/* Portfolio KPI Cards (100% derived from actual account & position records) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Total Portfolio Value</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#F5F7FF] tabular-nums">
            {formatCredits(totalPortfolioValue)}
          </div>
          <span className="text-xs text-[#8993A8] font-mono tabular-nums">
            Avail {formatCredits(profile.simulatedBalance)} + Active {formatCredits(activeExposure)}
          </span>
        </Card>

        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Simulated Available Balance</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#8B7CFF] tabular-nums">
            {formatCredits(profile.simulatedBalance)}
          </div>
          <span className="text-xs text-[#8993A8]">
            Deposited {formatCredits(profile.totalDepositedCredits)} Cr
          </span>
        </Card>

        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Total Realized P&amp;L</span>
          <div
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              realizedPnl >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'
            }`}
          >
            {formatSignedCredits(realizedPnl)}
          </div>
          <span className="text-xs text-[#8993A8]">Across {settledPositions.length} settled</span>
        </Card>

        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Win Rate &amp; Record</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#F5F7FF] tabular-nums">
            {winRate}%
          </div>
          <span className="text-xs text-[#8993A8] font-mono">
            {profile.winCount}W · {profile.lossCount}L · {profile.refundCount}R
          </span>
        </Card>
      </div>

      {/* Recharts Analytics */}
      <PortfolioAnalyticsCharts positions={positions} />

      {/* Positions & Recent Transactions Ledger */}
      <Card>
        <CardHeader>
          <CardTitle>Positions &amp; Recent Transactions</CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="active">
            <TabsList>
              <TabsTrigger value="active">Active ({activePositions.length})</TabsTrigger>
              <TabsTrigger value="wins">Winning ({winningPositions.length})</TabsTrigger>
              <TabsTrigger value="losses">Losing ({losingPositions.length})</TabsTrigger>
              <TabsTrigger value="history">Historical ({settledPositions.length})</TabsTrigger>
              <TabsTrigger value="transactions">
                Recent Transactions ({recentTransactions.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="active">
              <PositionTable
                rows={activePositions}
                emptyLabel="No active positions. Explore open markets to participate."
              />
            </TabsContent>
            <TabsContent value="wins">
              <PositionTable
                rows={winningPositions}
                emptyLabel="No winning predictions recorded yet."
              />
            </TabsContent>
            <TabsContent value="losses">
              <PositionTable
                rows={losingPositions}
                emptyLabel="No losing predictions recorded yet."
              />
            </TabsContent>
            <TabsContent value="history">
              <PositionTable
                rows={settledPositions}
                emptyLabel="No resolved or refunded positions yet."
              />
            </TabsContent>
            <TabsContent value="transactions">
              {recentTransactions.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <p className="text-sm text-[#8993A8]">
                    No simulated credit transactions recorded for this wallet yet.
                  </p>
                  <Button asChild variant="outline" size="sm">
                    <Link to="/markets">Browse Markets</Link>
                  </Button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.08] text-[#8993A8]">
                        <th className="py-3 pr-4 font-medium">Transaction</th>
                        <th className="py-3 px-4 font-medium">Market</th>
                        <th className="py-3 px-4 font-medium">Side</th>
                        <th className="py-3 px-4 font-medium text-right">Credit Delta</th>
                        <th className="py-3 pl-4 font-medium text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {recentTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 pr-4 font-mono text-[#F5F7FF] whitespace-nowrap">
                            {tx.type.replace('_', ' ')}
                          </td>
                          <td className="py-3 px-4 max-w-sm truncate">
                            <Link
                              to={`/markets/${tx.marketId}`}
                              className="text-[#F5F7FF] hover:text-[#8B7CFF]"
                            >
                              {tx.marketQuestion}
                            </Link>
                          </td>
                          <td className="py-3 px-4 font-mono font-semibold">
                            <span
                              className={
                                tx.side === 'UP' ? 'text-[#20C997]' : 'text-[#FF5C70]'
                              }
                            >
                              {tx.side}
                            </span>
                          </td>
                          <td
                            className={`py-3 px-4 font-mono text-right tabular-nums ${
                              tx.amountDelta >= 0 ? 'text-[#20C997]' : 'text-[#8993A8]'
                            }`}
                          >
                            {tx.amountDelta >= 0 ? '+' : ''}
                            {formatCredits(tx.amountDelta)} Cr
                          </td>
                          <td className="py-3 pl-4 font-mono text-right text-[#8993A8] whitespace-nowrap">
                            {formatTimestamp(tx.timestamp)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}

function PositionTable({
  rows,
  emptyLabel,
}: {
  rows: ReturnType<typeof usePulse>['positions'];
  emptyLabel: string;
}) {
  if (rows.length === 0) {
    return (
      <div className="py-10 text-center space-y-3">
        <p className="text-sm text-[#8993A8]">{emptyLabel}</p>
        <Button asChild variant="outline" size="sm">
          <Link to="/markets">Browse Markets</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-white/[0.08] text-[#8993A8]">
            <th className="py-3 pr-4 font-medium">Market</th>
            <th className="py-3 px-4 font-medium">Side</th>
            <th className="py-3 px-4 font-medium text-right">Staked</th>
            <th className="py-3 px-4 font-medium text-right">Payout</th>
            <th className="py-3 px-4 font-medium text-right">Realized P&amp;L</th>
            <th className="py-3 px-4 font-medium">Status</th>
            <th className="py-3 pl-4 font-medium text-right">Placed</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {rows.map((p) => (
            <tr key={p.id} className="hover:bg-white/[0.02]">
              <td className="py-3 pr-4">
                <Link
                  to={`/markets/${p.marketId}`}
                  className="font-medium text-[#F5F7FF] hover:text-[#8B7CFF]"
                >
                  {p.marketQuestion}
                </Link>
              </td>
              <td className="py-3 px-4 font-mono font-semibold">
                <span className={p.side === 'UP' ? 'text-[#20C997]' : 'text-[#FF5C70]'}>
                  {p.side}
                </span>
              </td>
              <td className="py-3 px-4 font-mono text-right tabular-nums">
                {formatCredits(p.amount)}
              </td>
              <td className="py-3 px-4 font-mono text-right tabular-nums">
                {p.status === 'ACTIVE' ? 'Pending' : formatCredits(p.payoutAmount)}
              </td>
              <td className="py-3 px-4 font-mono text-right tabular-nums">
                {p.status === 'ACTIVE' ? (
                  <span className="text-[#8993A8]">—</span>
                ) : (
                  <span className={p.realizedPnl >= 0 ? 'text-[#20C997]' : 'text-[#FF5C70]'}>
                    {formatSignedCredits(p.realizedPnl)}
                  </span>
                )}
              </td>
              <td className="py-3 px-4 font-mono text-[#F5F7FF]">{p.status}</td>
              <td className="py-3 pl-4 font-mono text-right text-[#8993A8] whitespace-nowrap">
                {formatTimestamp(p.placedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
