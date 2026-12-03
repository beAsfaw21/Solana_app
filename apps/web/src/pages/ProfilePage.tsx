import { useState } from 'react';
import { ExternalLink, RefreshCw, Shield, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { usePulse } from '@/contexts/PulseContext';
import { devnetExplorerAddressUrl, formatCredits, formatTimestamp } from '@/lib/utils';

export function ProfilePage() {
  const {
    session,
    profile,
    positions,
    devnetBalanceSol,
    setAuthModalOpen,
    signOutSession,
    updatePreferences,
    refreshDevnetBalance,
  } = usePulse();

  const [defaultStake, setDefaultStake] = useState(
    String(profile?.preferences.defaultStake ?? 50),
  );
  const [staleAlerts, setStaleAlerts] = useState(
    profile?.preferences.staleAlerts ?? true,
  );
  const [saving, setSaving] = useState(false);

  if (!session || !profile) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-8">
        <Card className="mx-auto max-w-lg p-8 text-center space-y-4">
          <Wallet className="mx-auto h-8 w-8 text-[#8B7CFF]" />
          <h1 className="font-display text-2xl font-bold text-[#F5F7FF]">
            Connect Wallet for Profile
          </h1>
          <p className="text-sm text-[#8993A8]">
            Connect Phantom, Solflare, or an ephemeral Devnet keypair to manage account preferences and inspect participation telemetry.
          </p>
          <Button onClick={() => setAuthModalOpen(true)}>Connect Wallet</Button>
        </Card>
      </div>
    );
  }

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericStake = Number(defaultStake);
    if (!Number.isFinite(numericStake) || numericStake < 1 || numericStake > 10_000) {
      toast.error('Default stake must be between 1 and 10,000 credits');
      return;
    }
    setSaving(true);
    try {
      await updatePreferences({
        defaultStake: numericStake,
        staleAlerts,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F5F7FF]">
          Trader Profile &amp; Wallet
        </h1>
        <p className="text-sm text-[#8993A8]">
          Solana Devnet identity, session verification status, and participation defaults.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Connected Solana Identity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-white/[0.06] bg-[#080B14] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-[#8993A8]">
                <span className="inline-flex items-center gap-1.5 text-[#20C997]">
                  <Shield className="h-3.5 w-3.5" />
                  Ed25519 Signature Verified
                </span>
                <span>
                  {session.signerType === 'WALLET_ADAPTER'
                    ? 'Solana Wallet Adapter'
                    : 'Devnet Ephemeral Signer'}
                </span>
              </div>

              <div className="font-mono text-sm text-[#F5F7FF] break-all">
                {session.walletAddress}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06] text-xs">
                <a
                  href={devnetExplorerAddressUrl(session.walletAddress)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#8B7CFF] hover:underline"
                >
                  Inspect on Solana Devnet Explorer
                  <ExternalLink className="h-3 w-3" />
                </a>

                <button
                  type="button"
                  onClick={() => void refreshDevnetBalance()}
                  className="inline-flex items-center gap-1.5 text-[#8993A8] hover:text-[#F5F7FF] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Devnet SOL: {devnetBalanceSol !== null ? `${devnetBalanceSol} SOL` : 'Unavailable'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                <span className="text-[#8993A8] block">Total Participations</span>
                <span className="font-mono text-lg font-semibold text-[#F5F7FF] tabular-nums">
                  {positions.length}
                </span>
              </div>
              <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3">
                <span className="text-[#8993A8] block">Total Payouts</span>
                <span className="font-mono text-lg font-semibold text-[#20C997] tabular-nums">
                  {formatCredits(profile.totalPayouts)}
                </span>
              </div>
              <div className="rounded-lg bg-[#080B14] border border-white/[0.06] p-3 col-span-2 sm:col-span-1">
                <span className="text-[#8993A8] block">Session Started</span>
                <span className="font-mono text-xs text-[#F5F7FF]">
                  {formatTimestamp(profile.createdAt)}
                </span>
              </div>
            </div>

            <div className="pt-2">
              <Button variant="danger" size="sm" onClick={() => void signOutSession()}>
                Disconnect Wallet Session
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Trading Preferences</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSavePrefs} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="pref-stake" className="text-xs text-[#8993A8]">
                  Default Participation Amount (Credits)
                </label>
                <Input
                  id="pref-stake"
                  type="number"
                  min={1}
                  max={10000}
                  value={defaultStake}
                  onChange={(e) => setDefaultStake(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#080B14] p-3.5">
                <div className="space-y-0.5 pr-4">
                  <div className="text-sm font-medium text-[#F5F7FF]">
                    Stale Oracle Warnings
                  </div>
                  <div className="text-xs text-[#8993A8]">
                    Highlight feeds exceeding the 30s Pyth freshness window.
                  </div>
                </div>
                <Switch
                  checked={staleAlerts}
                  onCheckedChange={setStaleAlerts}
                  aria-label="Toggle stale oracle warnings"
                />
              </div>

              <Button type="submit" disabled={saving} className="w-full">
                {saving ? 'Saving...' : 'Save Preferences'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
