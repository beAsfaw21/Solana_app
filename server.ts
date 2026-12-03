import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createPulseApp } from './apps/api/src/app.js';
import { PulseWebSocketHub } from './apps/api/src/ws/wsHub.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function main() {
  const { app, oracle, exchangeData, engine } = createPulseApp({ startLoops: true });
  const httpServer = http.createServer(app);
  const wsHub = new PulseWebSocketHub(httpServer, engine, oracle, exchangeData);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: path.resolve(__dirname, 'apps/web'),
      configFile: path.resolve(__dirname, 'apps/web/vite.config.ts'),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'apps/web/dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Pulse server listening on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`);
  });

  const shutdown = () => {
    engine.stopScheduler();
    oracle.stopPolling();
    exchangeData.stop();
    wsHub.close();
    httpServer.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start Pulse server:', err);
  process.exit(1);
});
