import { useMemo, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { Toaster } from 'sonner';
import { PulseProvider } from '@/contexts/PulseContext';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { WalletAuthModal } from '@/components/layout/WalletAuthModal';
import { DashboardPage } from '@/pages/DashboardPage';
import { TerminalPage } from '@/pages/TerminalPage';
import { DiscoverPage } from '@/pages/DiscoverPage';
import { MarketsPage } from '@/pages/MarketsPage';
import { MarketDetailPage } from '@/pages/MarketDetailPage';
import { PortfolioPage } from '@/pages/PortfolioPage';
import { ActivityPage } from '@/pages/ActivityPage';
import { ProfilePage } from '@/pages/ProfilePage';

export function App() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const endpoint =
    import.meta.env.VITE_SOLANA_RPC_URL || 'https://api.devnet.solana.com';

  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    [],
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect={false}>
        <WalletModalProvider>
          <BrowserRouter>
            <PulseProvider>
              <div className="min-h-screen flex bg-[#080B14] text-[#F5F7FF]">
                <Sidebar
                  mobileOpen={mobileMenuOpen}
                  onCloseMobile={() => setMobileMenuOpen(false)}
                />

                <div className="flex-1 min-w-0 flex flex-col">
                  <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />

                  <main className="flex-1">
                    <Routes>
                      <Route path="/" element={<DashboardPage />} />
                      <Route path="/terminal" element={<TerminalPage />} />
                      <Route path="/terminal/:asset" element={<TerminalPage />} />
                      <Route path="/discover" element={<DiscoverPage />} />
                      <Route path="/markets" element={<MarketsPage />} />
                      <Route path="/markets/:id" element={<MarketDetailPage />} />
                      <Route path="/portfolio" element={<PortfolioPage />} />
                      <Route path="/activity" element={<ActivityPage />} />
                      <Route path="/profile" element={<ProfilePage />} />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </main>

                  <footer className="border-t border-white/[0.06] py-5 text-xs text-[#8993A8]">
                    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
                      <span>Pulse Prediction Market Platform · Solana Devnet</span>
                      <span>Simulated Credit Participation · Pyth Hermes v2 Oracle</span>
                    </div>
                  </footer>
                </div>

                <WalletAuthModal />
                <Toaster
                  theme="dark"
                  position="bottom-right"
                  toastOptions={{
                    style: {
                      background: '#111827',
                      border: '1px solid rgba(245, 247, 255, 0.12)',
                      color: '#F5F7FF',
                    },
                  }}
                />
              </div>
            </PulseProvider>
          </BrowserRouter>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

export default App;
