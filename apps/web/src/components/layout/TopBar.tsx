import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePulse } from '@/contexts/PulseContext';
import { formatCredits, shortenAddress } from '@/lib/utils';

function getBreadcrumbLabel(pathname: string): string {
  if (pathname === '/') return 'Dashboard';
  if (pathname.startsWith('/terminal')) return 'Trading Terminal';
  if (pathname.startsWith('/discover')) return 'Discover Markets';
  if (pathname.startsWith('/markets/')) return 'Market Detail';
  if (pathname.startsWith('/markets')) return 'Markets Screener';
  if (pathname.startsWith('/portfolio')) return 'Portfolio';
  if (pathname.startsWith('/activity')) return 'Protocol Activity';
  if (pathname.startsWith('/profile')) return 'Trader Profile';
  return 'Pulse';
}

export function TopBar({ onOpenMobileMenu }: { onOpenMobileMenu: () => void }) {
  const { pathname } = useLocation();
  const { session, profile, stats, wsState, setAuthModalOpen, retryOracle } = usePulse();
  const [retrying, setRetrying] = useState(false);

  const oracleHealth = stats?.oracleHealth;
  const oracleLive = oracleHealth?.status === 'LIVE' && wsState === 'connected';

  const handleRetryOracle = async () => {
    setRetrying(true);
    try {
      await retryOracle();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 h-16 border-b border-white/[0.08] bg-[#080B14]/90 backdrop-blur-md">
      <div className="flex h-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Left Zone: Mobile toggle + Contextual Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={onOpenMobileMenu}
            className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.08] text-[#8993A8] hover:text-[#F5F7FF]"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-2 text-sm min-w-0 truncate">
            <span className="text-[#8993A8] hidden sm:inline">Pulse</span>
            <span className="text-[#8993A8] hidden sm:inline" aria-hidden="true">/</span>
            <span className="font-display font-semibold text-[#F5F7FF] truncate">
              {getBreadcrumbLabel(pathname)}
            </span>
          </div>
        </div>

        {/* Right Zone: Honest Oracle Stream Indicator + Wallet Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void handleRetryOracle()}
            title={
              oracleLive
                ? 'Live Pyth Hermes v2 & WebSocket connected'
                : oracleHealth?.lastError || 'Pyth Hermes unreachable — using stale demo baseline'
            }
            className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#111827] px-3 py-1.5 text-xs font-mono transition-colors hover:border-white/20 cursor-pointer whitespace-nowrap"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                oracleLive ? 'bg-[#20C997]' : 'bg-[#FF5C70]'
              }`}
              aria-hidden="true"
            />
            <span className={oracleLive ? 'text-[#20C997]' : 'text-[#FF5C70]'}>
              {oracleLive ? 'Pyth Live' : 'Oracle Stale'}
            </span>
            {!oracleLive && (
              <RefreshCw
                className={`h-3 w-3 text-[#8993A8] ${retrying ? 'animate-spin' : ''}`}
              />
            )}
          </button>

          {session && profile && (
            <span className="hidden md:inline-block font-mono text-xs text-[#8993A8] tabular-nums whitespace-nowrap">
              {formatCredits(profile.simulatedBalance)} Cr
            </span>
          )}

          <Button
            variant={session ? 'secondary' : 'default'}
            size="sm"
            onClick={() => setAuthModalOpen(true)}
            className={session ? 'font-mono' : ''}
          >
            {session ? shortenAddress(session.walletAddress, 4) : 'Connect Wallet'}
          </Button>
        </div>
      </div>
    </header>
  );
}
