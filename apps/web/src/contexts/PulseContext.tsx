import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import { useWallet } from '@solana/wallet-adapter-react';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { toast } from 'sonner';
import type {
  ActivityEvent,
  Market,
  PlatformStats,
  Position,
  PricePoint,
  UserPreferences,
  UserProfile,
  WSServerEvent,
} from '@pulse/shared';
import { pulseApi, setMemorySessionToken } from '@/lib/api';
import { PulseWSClient, type WSConnectionState } from '@/lib/wsClient';

export interface AuthSessionState {
  walletAddress: string;
  role: 'USER' | 'ADMIN';
  signerType: 'WALLET_ADAPTER' | 'DEVNET_EPHEMERAL';
}

interface PulseContextValue {
  markets: Market[];
  prices: Record<string, PricePoint>;
  stats: PlatformStats | null;
  activities: ActivityEvent[];
  loading: boolean;
  error: string | null;
  wsState: WSConnectionState;
  serverNow: number;
  session: AuthSessionState | null;
  profile: UserProfile | null;
  positions: Position[];
  devnetBalanceSol: number | null;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  authenticating: boolean;
  refreshAll: () => Promise<void>;
  authenticateConnectedWallet: () => Promise<void>;
  authenticateEphemeralDevnetKeypair: () => Promise<void>;
  signOutSession: () => Promise<void>;
  requestFaucet: (amount?: number) => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  refreshDevnetBalance: (walletAddress?: string) => Promise<void>;
  retryOracle: () => Promise<void>;
}

const PulseContext = createContext<PulseContextValue | null>(null);

const DEVNET_RPC =
  import.meta.env.VITE_SOLANA_RPC_URL || 'https://api.devnet.solana.com';

export function PulseProvider({ children }: { children: React.ReactNode }) {
  const wallet = useWallet();
  const devnetConn = useMemo(() => new Connection(DEVNET_RPC, 'confirmed'), []);

  const [markets, setMarkets] = useState<Market[]>([]);
  const [prices, setPrices] = useState<Record<string, PricePoint>>({});
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsState, setWsState] = useState<WSConnectionState>('connecting');
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [tickNow, setTickNow] = useState(() => Date.now());

  const [session, setSession] = useState<AuthSessionState | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [positions, setPositions] = useState<Position[]>([]);
  const [devnetBalanceSol, setDevnetBalanceSol] = useState<number | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authenticating, setAuthenticating] = useState(false);

  const sessionWalletRef = useRef<string | null>(null);
  sessionWalletRef.current = session?.walletAddress ?? null;

  const refreshDevnetBalance = useCallback(
    async (addr?: string) => {
      const target = addr || sessionWalletRef.current || wallet.publicKey?.toBase58();
      if (!target) {
        setDevnetBalanceSol(null);
        return;
      }
      try {
        const lamports = await devnetConn.getBalance(new PublicKey(target));
        setDevnetBalanceSol(Number((Number(lamports) / LAMPORTS_PER_SOL).toFixed(4)));
      } catch {
        setDevnetBalanceSol(null);
      }
    },
    [devnetConn, wallet.publicKey],
  );

  const refreshAll = useCallback(async () => {
    try {
      setError(null);
      const [marketsRes, statsRes, activityRes] = await Promise.all([
        pulseApi.getMarkets(),
        pulseApi.getStats(),
        pulseApi.getActivity(80),
      ]);
      setMarkets(marketsRes.markets);
      setStats(statsRes.stats);
      setPrices(statsRes.prices);
      setActivities(activityRes.activity);
      setClockOffsetMs(marketsRes.serverTime - Date.now());

      if (sessionWalletRef.current) {
        const port = await pulseApi.getPortfolio();
        setProfile(port.profile);
        setPositions(port.positions);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Pulse data');
    } finally {
      setLoading(false);
    }
  }, []);

  // 1-second timer for synchronized live countdowns
  useEffect(() => {
    const id = window.setInterval(() => setTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Initial load + resilient WebSocket sync
  useEffect(() => {
    void refreshAll();

    const handleEvent = (event: WSServerEvent) => {
      switch (event.type) {
        case 'sync:init':
          setClockOffsetMs(event.payload.serverTime - Date.now());
          setPrices(event.payload.prices);
          setStats(event.payload.stats);
          break;
        case 'prices:tick':
          setClockOffsetMs(event.payload.serverTime - Date.now());
          setPrices(event.payload.prices);
          break;
        case 'market:created':
          setMarkets((prev) => {
            if (prev.some((m) => m.id === event.payload.id)) return prev;
            return [event.payload, ...prev];
          });
          break;
        case 'market:updated':
          setMarkets((prev) =>
            prev.map((m) => (m.id === event.payload.id ? event.payload : m)),
          );
          break;
        case 'market:resolved':
          setMarkets((prev) =>
            prev.map((m) => (m.id === event.payload.id ? event.payload : m)),
          );
          toast.info(`Market resolved: ${event.payload.question}`, {
            description: `Outcome: ${event.payload.outcome ?? 'Settled'}`,
          });
          break;
        case 'activity:new':
          setActivities((prev) => {
            if (prev.some((a) => a.id === event.payload.id)) return prev;
            return [event.payload, ...prev].slice(0, 120);
          });
          break;
        case 'portfolio:updated':
          if (event.payload.walletAddress === sessionWalletRef.current) {
            setProfile(event.payload.profile);
            setPositions(event.payload.positions);
          }
          break;
      }
    };

    const wsClient = new PulseWSClient(
      handleEvent,
      setWsState,
      () => {
        void refreshAll();
      },
    );
    wsClient.connect();
    return () => wsClient.disconnect();
  }, [refreshAll]);

  const authenticateConnectedWallet = useCallback(async () => {
    if (!wallet.publicKey) {
      throw new Error('Connect Phantom or Solflare first');
    }
    if (!wallet.signMessage) {
      throw new Error('Connected wallet does not support message signing');
    }

    setAuthenticating(true);
    try {
      const walletAddress = wallet.publicKey.toBase58();
      const challenge = await pulseApi.issueNonce(walletAddress);
      const messageBytes = new TextEncoder().encode(challenge.message);
      const signatureBytes = await wallet.signMessage(messageBytes);
      const signature = bs58.encode(signatureBytes);

      const verified = await pulseApi.verifySignature({
        walletAddress,
        nonce: challenge.nonce,
        signature,
      });

      setMemorySessionToken(verified.token);
      setSession({
        walletAddress,
        role: verified.session.role,
        signerType: 'WALLET_ADAPTER',
      });
      setProfile(verified.profile);
      const port = await pulseApi.getPortfolio();
      setPositions(port.positions);
      void refreshDevnetBalance(walletAddress);
      setAuthModalOpen(false);
      toast.success('Solana wallet authenticated');
    } finally {
      setAuthenticating(false);
    }
  }, [wallet, refreshDevnetBalance]);

  const authenticateEphemeralDevnetKeypair = useCallback(async () => {
    setAuthenticating(true);
    try {
      // Ephemeral Devnet keypair held only in memory for preview/testing without browser extension
      const keypair = nacl.sign.keyPair();
      const walletAddress = bs58.encode(keypair.publicKey);
      const challenge = await pulseApi.issueNonce(walletAddress);
      const messageBytes = new TextEncoder().encode(challenge.message);
      const signatureBytes = nacl.sign.detached(messageBytes, keypair.secretKey);
      const signature = bs58.encode(signatureBytes);

      const verified = await pulseApi.verifySignature({
        walletAddress,
        nonce: challenge.nonce,
        signature,
      });

      setMemorySessionToken(verified.token);
      setSession({
        walletAddress,
        role: verified.session.role,
        signerType: 'DEVNET_EPHEMERAL',
      });
      setProfile(verified.profile);
      const port = await pulseApi.getPortfolio();
      setPositions(port.positions);
      void refreshDevnetBalance(walletAddress);
      setAuthModalOpen(false);
      toast.success('Devnet ephemeral signer authenticated with 1,000 simulated credits');
    } finally {
      setAuthenticating(false);
    }
  }, [refreshDevnetBalance]);

  const signOutSession = useCallback(async () => {
    setMemorySessionToken(null);
    setSession(null);
    setProfile(null);
    setPositions([]);
    setDevnetBalanceSol(null);
    if (wallet.connected) {
      await wallet.disconnect().catch(() => {});
    }
    toast.message('Wallet session disconnected');
  }, [wallet]);

  const requestFaucet = useCallback(async (amount = 1000) => {
    const res = await pulseApi.requestFaucet(amount);
    setProfile(res.profile);
    toast.success(`Added ${amount.toLocaleString()} simulated credits`);
  }, []);

  const updatePreferences = useCallback(async (patch: Partial<UserPreferences>) => {
    const res = await pulseApi.updatePreferences(patch);
    setProfile(res.profile);
    toast.success('Preferences saved');
  }, []);

  const retryOracle = useCallback(async () => {
    const res = await pulseApi.retryOracle();
    setPrices(res.prices);
    setStats((prev) => (prev ? { ...prev, oracleHealth: res.oracleHealth } : prev));
    if (res.oracleHealth.status === 'LIVE') {
      toast.success('Live Pyth Hermes feed restored');
    } else {
      toast.error(res.oracleHealth.lastError || 'Pyth Hermes oracle unreachable in current environment');
    }
  }, []);

  const value: PulseContextValue = {
    markets,
    prices,
    stats,
    activities,
    loading,
    error,
    wsState,
    serverNow: tickNow + clockOffsetMs,
    session,
    profile,
    positions,
    devnetBalanceSol,
    authModalOpen,
    setAuthModalOpen,
    authenticating,
    refreshAll,
    authenticateConnectedWallet,
    authenticateEphemeralDevnetKeypair,
    signOutSession,
    requestFaucet,
    updatePreferences,
    refreshDevnetBalance,
    retryOracle,
  };

  return <PulseContext.Provider value={value}>{children}</PulseContext.Provider>;
}

export function usePulse(): PulseContextValue {
  const ctx = useContext(PulseContext);
  if (!ctx) {
    throw new Error('usePulse must be used within PulseProvider');
  }
  return ctx;
}
