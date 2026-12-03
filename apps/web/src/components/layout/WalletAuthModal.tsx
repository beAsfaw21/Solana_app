import { useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { useWalletModal } from '@solana/wallet-adapter-react-ui';
import { KeyRound, LogOut, ShieldCheck, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { usePulse } from '@/contexts/PulseContext';
import { formatCredits, shortenAddress } from '@/lib/utils';

export function WalletAuthModal() {
  const wallet = useWallet();
  const { setVisible: setWalletAdapterModalVisible } = useWalletModal();
  const {
    authModalOpen,
    setAuthModalOpen,
    session,
    profile,
    devnetBalanceSol,
    authenticating,
    authenticateConnectedWallet,
    authenticateEphemeralDevnetKeypair,
    signOutSession,
  } = usePulse();
  const [localError, setLocalError] = useState<string | null>(null);

  const handleWalletSignIn = async () => {
    setLocalError(null);
    try {
      await authenticateConnectedWallet();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Wallet signature failed';
      setLocalError(msg);
      toast.error(msg);
    }
  };

  const handleEphemeralSignIn = async () => {
    setLocalError(null);
    try {
      await authenticateEphemeralDevnetKeypair();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ephemeral authentication failed';
      setLocalError(msg);
      toast.error(msg);
    }
  };

  return (
    <Dialog open={authModalOpen} onOpenChange={setAuthModalOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {session ? 'Solana Session Active' : 'Connect Solana Wallet'}
          </DialogTitle>
          <DialogDescription>
            Authenticate with a cryptographic Ed25519 challenge signature. Private keys never leave your browser.
          </DialogDescription>
        </DialogHeader>

        {session ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-white/[0.08] bg-[#080B14] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#8993A8]">
                <span>Connected Address</span>
                <span>{session.signerType === 'WALLET_ADAPTER' ? 'Solana Wallet Adapter' : 'Devnet Ephemeral Signer'}</span>
              </div>
              <p className="font-mono text-sm text-[#F5F7FF] break-all">
                {session.walletAddress}
              </p>
              <div className="pt-2 border-t border-white/[0.06] grid grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-xs text-[#8993A8]">Simulated Credits</div>
                  <div className="font-mono font-semibold text-[#20C997] tabular-nums">
                    {formatCredits(profile?.simulatedBalance ?? 0)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#8993A8]">Devnet SOL Balance</div>
                  <div className="font-mono font-semibold text-[#F5F7FF] tabular-nums">
                    {devnetBalanceSol !== null ? `${devnetBalanceSol} SOL` : '—'}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <Button variant="outline" onClick={() => setAuthModalOpen(false)}>
                Close
              </Button>
              <Button variant="danger" onClick={() => void signOutSession()}>
                <LogOut className="h-4 w-4" />
                Disconnect
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-white/[0.08] bg-[#080B14] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-medium text-[#F5F7FF]">
                  <Wallet className="h-4 w-4 text-[#8B7CFF]" />
                  <span>Phantom / Solflare (Devnet)</span>
                </div>
                {wallet.connected && wallet.publicKey && (
                  <span className="font-mono text-xs text-[#20C997]">
                    {shortenAddress(wallet.publicKey.toBase58(), 4)}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#8993A8]">
                Select your installed Solana browser wallet and verify ownership with a single off-chain signature.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setAuthModalOpen(false);
                    setWalletAdapterModalVisible(true);
                  }}
                >
                  {wallet.connected ? 'Switch Wallet' : 'Select Wallet'}
                </Button>
                {wallet.connected && (
                  <Button
                    size="sm"
                    disabled={authenticating}
                    onClick={() => void handleWalletSignIn()}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {authenticating ? 'Verifying...' : 'Sign In & Verify'}
                  </Button>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-white/[0.08] bg-[#080B14] p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium text-[#F5F7FF]">
                <KeyRound className="h-4 w-4 text-[#20C997]" />
                <span>Devnet Ephemeral Keypair (No Extension)</span>
              </div>
              <p className="text-xs text-[#8993A8]">
                Generates a temporary in-memory Solana Ed25519 keypair in your browser and authenticates with 1,000 simulated credits for immediate testing.
              </p>
              <Button
                variant="outline"
                size="sm"
                disabled={authenticating}
                onClick={() => void handleEphemeralSignIn()}
              >
                {authenticating ? 'Signing...' : 'Create Ephemeral Session'}
              </Button>
            </div>

            {localError && (
              <p className="text-xs text-[#FF5C70]">{localError}</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
