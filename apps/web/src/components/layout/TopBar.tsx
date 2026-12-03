import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePulse } from '@/contexts/PulseContext';
import { shortenAddress } from '@/lib/utils';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/markets', label: 'Markets', end: false },
  { to: '/portfolio', label: 'Portfolio', end: false },
  { to: '/activity', label: 'Activity', end: false },
  { to: '/profile', label: 'Profile', end: false },
];

export function TopBar() {
  const { session, setAuthModalOpen } = usePulse();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#080B14]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-element Brand Wordmark */}
        <NavLink
          to="/"
          className="font-display text-lg font-bold tracking-tight text-[#F5F7FF] whitespace-nowrap shrink-0"
        >
          Pulse
        </NavLink>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `whitespace-nowrap shrink-0 transition-colors duration-150 py-1 border-b-2 ${
                  isActive
                    ? 'text-[#F5F7FF] border-[#8B7CFF]'
                    : 'text-[#8993A8] border-transparent hover:text-[#F5F7FF]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        {/* Zone 3: Primary action button */}
        <div className="flex items-center gap-3 shrink-0">
          <Button
            variant={session ? 'secondary' : 'default'}
            size="sm"
            onClick={() => setAuthModalOpen(true)}
            className={session ? 'font-mono' : ''}
          >
            {session ? shortenAddress(session.walletAddress, 4) : 'Connect Wallet'}
          </Button>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] text-[#8993A8] hover:text-[#F5F7FF]"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav className="md:hidden border-t border-white/[0.08] bg-[#080B14] px-4 py-3 flex flex-col gap-2">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap ${
                  isActive
                    ? 'bg-[#182235] text-[#F5F7FF]'
                    : 'text-[#8993A8] hover:text-[#F5F7FF]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      )}
    </header>
  );
}
