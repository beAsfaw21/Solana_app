import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { AuthService } from './services/authService.js';
import { ExchangeMarketDataService } from './services/exchangeMarketData.js';
import { HttpError, MarketEngine } from './services/marketEngine.js';
import { PythOracleService } from './services/pythOracle.js';
import { createApiRouter } from './routes/api.js';

export interface PulseAppContext {
  app: express.Express;
  oracle: PythOracleService;
  exchangeData: ExchangeMarketDataService;
  engine: MarketEngine;
  authService: AuthService;
}

export function createPulseApp(options?: { startLoops?: boolean }): PulseAppContext {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Explicit CORS policy if external origin configured; never wildcard on authenticated APIs
  const allowedOrigin = process.env.ALLOWED_ORIGIN?.trim();
  if (allowedOrigin) {
    app.use((req: Request, res: Response, next: NextFunction) => {
      const origin = req.headers.origin;
      if (origin === allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '64kb' }));

  const oracle = new PythOracleService();
  const exchangeData = new ExchangeMarketDataService();
  const engine = new MarketEngine(oracle);
  const authService = new AuthService();

  if (options?.startLoops !== false) {
    oracle.startPolling(2500);
    exchangeData.start();
    engine.startScheduler(1000);
  }

  app.use('/api', createApiRouter(engine, oracle, authService, exchangeData));

  // Structured JSON error handler for /api/*
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Internal server error' });
  });

  return { app, oracle, exchangeData, engine, authService };
}
