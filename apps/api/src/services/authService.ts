import crypto from 'node:crypto';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { PublicKey } from '@solana/web3.js';

interface PendingNonce {
  nonce: string;
  walletAddress: string;
  message: string;
  expiresAt: number;
}

export interface SessionPayload {
  walletAddress: string;
  role: 'USER' | 'ADMIN';
  iat: number;
  exp: number;
}

export class AuthService {
  private readonly sessionSecret: Buffer;
  private readonly nonces = new Map<string, PendingNonce>();
  private readonly adminWallets = new Set<string>();

  constructor(secretOverride?: string) {
    const configured = secretOverride || process.env.SESSION_SECRET;
    this.sessionSecret = configured && configured.length >= 16
      ? Buffer.from(configured, 'utf-8')
      : crypto.randomBytes(32);

    const envAdmins = (process.env.PULSE_ADMIN_WALLETS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const admin of envAdmins) {
      this.adminWallets.add(admin);
    }
  }

  public addAdminWallet(walletAddress: string): void {
    this.adminWallets.add(walletAddress);
  }

  public isAdmin(walletAddress: string): boolean {
    return this.adminWallets.has(walletAddress);
  }

  public issueNonce(walletAddress: string): { nonce: string; message: string; expiresAt: number } {
    // Validate public key format strictly via @solana/web3.js
    new PublicKey(walletAddress);

    const nonce = crypto.randomBytes(16).toString('hex');
    const expiresAt = Date.now() + 5 * 60 * 1000;
    const message = [
      'Pulse Prediction Market Authentication',
      `Wallet: ${walletAddress}`,
      `Nonce: ${nonce}`,
      `Cluster: ${process.env.SOLANA_CLUSTER || 'devnet'}`,
      `Expires: ${new Date(expiresAt).toISOString()}`,
    ].join('\n');

    this.nonces.set(nonce, {
      nonce,
      walletAddress,
      message,
      expiresAt,
    });

    this.pruneExpiredNonces();
    return { nonce, message, expiresAt };
  }

  public verifyWalletSignature(
    walletAddress: string,
    nonce: string,
    signatureBase58: string,
  ): { token: string; session: SessionPayload } {
    const pending = this.nonces.get(nonce);
    if (!pending) {
      throw new Error('Authentication challenge not found or already used');
    }
    if (pending.walletAddress !== walletAddress) {
      throw new Error('Wallet address does not match challenge');
    }
    if (Date.now() > pending.expiresAt) {
      this.nonces.delete(nonce);
      throw new Error('Authentication challenge expired');
    }

    let pubkeyBytes: Uint8Array;
    let sigBytes: Uint8Array;
    try {
      pubkeyBytes = new PublicKey(walletAddress).toBytes();
      sigBytes = bs58.decode(signatureBase58);
    } catch {
      throw new Error('Malformed Solana public key or signature encoding');
    }

    if (sigBytes.length !== 64) {
      throw new Error('Invalid Ed25519 signature length');
    }

    const messageBytes = new TextEncoder().encode(pending.message);
    const verified = nacl.sign.detached.verify(messageBytes, sigBytes, pubkeyBytes);
    if (!verified) {
      throw new Error('Invalid wallet signature');
    }

    // Single-use nonce replay protection
    this.nonces.delete(nonce);

    const now = Date.now();
    const session: SessionPayload = {
      walletAddress,
      role: this.isAdmin(walletAddress) ? 'ADMIN' : 'USER',
      iat: now,
      exp: now + 12 * 60 * 60 * 1000, // 12 hours
    };

    return {
      token: this.signSession(session),
      session,
    };
  }

  public signSession(payload: SessionPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  public verifySessionToken(token: string): SessionPayload | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !providedSig) return null;

    const expectedSig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(encoded)
      .digest('base64url');

    const providedBuf = Buffer.from(providedSig, 'utf-8');
    const expectedBuf = Buffer.from(expectedSig, 'utf-8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
      if (!parsed.walletAddress || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  private pruneExpiredNonces(): void {
    const now = Date.now();
    for (const [key, item] of this.nonces.entries()) {
      if (now > item.expiresAt) {
        this.nonces.delete(key);
      }
    }
  }
}
