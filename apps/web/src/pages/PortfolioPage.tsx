import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Coins, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PortfolioAnalyticsCharts } from '@/components/charts/PortfolioAnalyticsCharts';
import { usePulse } from '@/contexts/PulseContext';
import { formatCredits, formatSignedCredits, formatTimestamp } from '@/lib/utils';

export function PortfolioPage() {
  const { session, profile, positions, setAuthModalOpen, requestFaucet } = usePulse();
  const [faucetLoading, setFaucetLoading] = useState(false);

  if (!session || !profile) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-8">
        <Card className="mx-auto max-w-lg p-8 text-center space-y-4">
          <Wallet className="mx-auto h-8 w-8 text-[#8B7CFF]" />
          <h1 className="font-display text-2xl font-bold text-[#F5F7FF]">
            Connect Wallet to View Portfolio
          </h1>
          <p className="text-sm text-[#8993A8]">
            Authenticate with a Solana wallet or ephemeral Devnet keypair to manage simulated credits, active positions, and realized P&amp;L analytics.
          </p>
          <Button onClick={() => setAuthModalOpen(true)}>Connect Wallet</Button>
        </Card>
      </div>
    );
  }

  const activePositions = positions.filter((p) => p.status === 'ACTIVE');
  const settledPositions = positions.filter((p) => p.status !== 'ACTIVE');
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
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F7FF]">
            Portfolio &amp; Performance
          </h1>
          <p className="text-sm text-[#8993A8]">
            Track simulated credit balances, active prediction positions, and settlement P&amp;L.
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

      {/* Portfolio KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Available Balance</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#F5F7FF] tabular-nums">
            {formatCredits(profile.simulatedBalance)}
          </div>
          <span className="text-xs text-[#8993A8]">Simulated Credits</span>
        </Card>

        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Realized P&amp;L</span>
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
          <span className="text-xs text-[#8993A8]">Win Rate</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#8B7CFF] tabular-nums">
            {winRate}%
          </div>
          <span className="text-xs text-[#8993A8]">
            {profile.winCount}W / {profile.lossCount}L / {profile.refundCount}R
          </span>
        </Card>

        <Card className="p-5">
          <span className="text-xs text-[#8993A8]">Total Staked</span>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#F5F7FF] tabular-nums">
            {formatCredits(profile.totalWagered)}
          </div>
          <span className="text-xs text-[#8993A8]">
            {activePositions.length} active positions
          </span>
        </Card>
      </div>

      {/* Recharts Analytics */}
      <PortfolioAnalyticsCharts positions={positions} />

      {/* Positions Ledger */}
      <Card>
        <CardHeader>
          <CardTitle>Positions &amp; Settlement Ledger</CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="active">
            <TabsList>
              <TabsTrigger value="active">Active ({activePositions.length})</TabsTrigger>
              <TabsTrigger value="settled">
                Resolved &amp; Refunded ({settledPositions.length})
              </TabsTrigger>
              <TabsTrigger value="all">All ({positions.length})</TabsTrigger>
            </TabsList>

            <TabsContent value="active">
              <PositionTable rows={activePositions} emptyLabel="No active positions. Explore open markets to participate." />
            </TabsContent>
            <TabsContent value="settled">
              <PositionTable rows={settledPositions} emptyLabel="No settled positions yet." />
            </TabsContent>
            <TabsContent value="all">
              <PositionTable rows={positions} emptyLabel="No prediction history recorded for this wallet." />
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
              <td className="py-3 pl-4 font-mono text-right text-[#8993A8]">
                {formatTimestamp(p.placedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
