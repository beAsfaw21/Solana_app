import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { AuthService, SessionPayload } from '../services/authService.js';

export interface AuthenticatedRequest extends Request {
  session?: SessionPayload;
}

export const authRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a minute.' },
});

export const writeRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Slow down market submissions.' },
});

export function requireAuth(authService: AuthService) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required (missing Bearer token)' });
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    const session = authService.verifySessionToken(token);
    if (!session) {
      res.status(401).json({ error: 'Invalid or expired session token' });
      return;
    }
    req.session = session;
    next();
  };
}

export function optionalAuth(authService: AuthService) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const token = header.slice('Bearer '.length).trim();
      const session = authService.verifySessionToken(token);
      if (session) {
        req.session = session;
      }
    }
    next();
  };
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.session) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.session.role !== 'ADMIN') {
    res.status(403).json({ error: 'Forbidden: authority role required for this action' });
    return;
  }
  next();
}
