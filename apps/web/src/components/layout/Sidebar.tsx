import { NavLink } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  CandlestickChart,
  Compass,
  LayoutDashboard,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { usePulse } from '@/contexts/PulseContext';
import { formatCredits, shortenAddress } from '@/lib/utils';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/terminal', label: 'Trading Terminal', icon: CandlestickChart, end: false },
  { to: '/discover', label: 'Discover', icon: Compass, end: false },
  { to: '/markets', label: 'Markets', icon: BarChart3, end: false },
  { to: '/portfolio', label: 'Portfolio', icon: Wallet, end: false },
  { to: '/activity', label: 'Activity', icon: Activity, end: false },
  { to: '/profile', label: 'Profile', icon: User, end: false },
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const { session, profile, setAuthModalOpen } = usePulse();

  const content = (
    <div className="flex h-full flex-col justify-between bg-[#080B14] border-r border-white/[0.08] px-4 py-5">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <NavLink
            to="/"
            onClick={onCloseMobile}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#8B7CFF]/15 border border-[#8B7CFF]/35">
              <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                <path
                  d="M3 12h4l2.5-6 4 12 2.5-6H21"
                  stroke="#8B7CFF"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-[#F5F7FF]">
              Pulse
            </span>
          </NavLink>

          <button
            type="button"
            aria-label="Close navigation"
            onClick={onCloseMobile}
            className="lg:hidden rounded-lg p-1.5 text-[#8993A8] hover:bg-white/[0.05] hover:text-[#F5F7FF]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary Navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                    isActive
                      ? 'bg-[#182235] text-[#F5F7FF] border border-white/[0.08]'
                      : 'text-[#8993A8] border border-transparent hover:bg-white/[0.03] hover:text-[#F5F7FF]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Bottom Wallet & Simulated Balance Card */}
      <div className="rounded-xl border border-white/[0.08] bg-[#111827] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-[11px] text-[#8993A8]">
          <span>Solana Devnet</span>
          <span>Simulated Mode</span>
        </div>

        {session && profile ? (
          <>
            <div>
              <div className="text-xs text-[#8993A8]">Simulated Balance</div>
              <div className="font-mono text-base font-semibold text-[#20C997] tabular-nums">
                {formatCredits(profile.simulatedBalance)} Cr
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                setAuthModalOpen(true);
              }}
              className="w-full rounded-lg border border-white/[0.08] bg-[#080B14] px-3 py-2 text-left font-mono text-xs text-[#F5F7FF] hover:border-[#8B7CFF]/40 transition-colors cursor-pointer"
            >
              {shortenAddress(session.walletAddress, 5)}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              setAuthModalOpen(true);
            }}
            className="w-full rounded-lg bg-[#8B7CFF] px-3 py-2 text-xs font-semibold text-[#080B14] hover:bg-[#9D90FF] transition-colors cursor-pointer"
          >
            Connect Wallet
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[240px] shrink-0 sticky top-0 h-screen">
        {content}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-64 max-w-[80vw] h-full z-10">
            {content}
          </div>
        </div>
      )}
    </>
  );
}
