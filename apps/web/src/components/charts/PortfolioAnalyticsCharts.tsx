import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Position } from '@pulse/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCredits } from '@/lib/utils';

export function PortfolioAnalyticsCharts({ positions }: { positions: Position[] }) {
  const settled = [...positions]
    .filter((p) => p.status !== 'ACTIVE' && p.settledAt !== null)
    .sort((a, b) => (a.settledAt ?? 0) - (b.settledAt ?? 0));

  let runningPnl = 0;
  const pnlSeries = settled.map((p, idx) => {
    runningPnl = Number((runningPnl + p.realizedPnl).toFixed(2));
    return {
      index: `#${idx + 1}`,
      asset: p.assetSymbol,
      cumulativePnl: runningPnl,
      tradePnl: p.realizedPnl,
    };
  });

  const byAssetMap = new Map<string, { asset: string; staked: number; pnl: number }>();
  for (const p of positions) {
    const entry = byAssetMap.get(p.assetSymbol) ?? { asset: p.assetSymbol, staked: 0, pnl: 0 };
    entry.staked = Number((entry.staked + p.amount).toFixed(2));
    entry.pnl = Number((entry.pnl + p.realizedPnl).toFixed(2));
    byAssetMap.set(p.assetSymbol, entry);
  }
  const assetBreakdown = Array.from(byAssetMap.values());

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Cumulative Realized P&amp;L</CardTitle>
        </CardHeader>
        <CardContent>
          {pnlSeries.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-sm text-[#8993A8]">
              Settle at least one market prediction to plot realized P&amp;L curve.
            </div>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={pnlSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="pulsePnlGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8B7CFF" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#8B7CFF" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(245,247,255,0.06)" vertical={false} />
                  <XAxis dataKey="index" stroke="#8993A8" fontSize={11} tickLine={false} />
                  <YAxis stroke="#8993A8" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111827',
                      borderColor: 'rgba(245,247,255,0.12)',
                      borderRadius: '8px',
                      color: '#F5F7FF',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [`${formatCredits(Number(val))} Credits`, 'Cumulative P&L']}
                  />
                  <Area
                    type="monotone"
                    dataKey="cumulativePnl"
                    stroke="#8B7CFF"
                    strokeWidth={2}
                    fill="url(#pulsePnlGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Participation Volume by Asset</CardTitle>
        </CardHeader>
        <CardContent>
          {assetBreakdown.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-sm text-[#8993A8]">
              No asset exposure yet. Participate in a market to track exposure.
            </div>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={assetBreakdown} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(245,247,255,0.06)" vertical={false} />
                  <XAxis dataKey="asset" stroke="#8993A8" fontSize={11} tickLine={false} />
                  <YAxis stroke="#8993A8" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111827',
                      borderColor: 'rgba(245,247,255,0.12)',
                      borderRadius: '8px',
                      color: '#F5F7FF',
                      fontSize: '12px',
                    }}
                    formatter={(val) => [`${formatCredits(Number(val))} Credits`, 'Staked']}
                  />
                  <Bar dataKey="staked" fill="#20C997" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
