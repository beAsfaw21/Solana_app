import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { MarketEngine } from '../services/marketEngine.js';
import type { PythOracleService } from '../services/pythOracle.js';
import type { WSServerEvent } from '../../../../packages/shared/src/index.js';

export class PulseWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly clients = new Set<WebSocket>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private unsubscribeEngine: (() => void) | null = null;

  constructor(
    httpServer: HttpServer,
    private readonly engine: MarketEngine,
    private readonly oracle: PythOracleService,
  ) {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });

    this.wss.on('connection', (socket) => {
      this.clients.add(socket);

      // Send full initial state snapshot on connect/reconnect
      const initPayload: WSServerEvent = {
        type: 'sync:init',
        payload: {
          serverTime: Date.now(),
          prices: this.oracle.getLatestSnapshot(),
          stats: this.engine.getPlatformStats(),
        },
      };
      this.safeSend(socket, initPayload);

      socket.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string };
          if (msg.type === 'ping') {
            this.safeSend(socket, { type: 'pong', serverTime: Date.now() });
          } else if (msg.type === 'sync:request') {
            this.safeSend(socket, {
              type: 'sync:init',
              payload: {
                serverTime: Date.now(),
                prices: this.oracle.getLatestSnapshot(),
                stats: this.engine.getPlatformStats(),
              },
            });
          }
        } catch {
          // Ignore malformed client frames
        }
      });

      socket.on('close', () => {
        this.clients.delete(socket);
      });

      socket.on('error', () => {
        this.clients.delete(socket);
      });
    });

    this.unsubscribeEngine = this.engine.subscribe((event) => {
      this.broadcast(event);
    });

    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (client.readyState === WebSocket.OPEN) {
          client.ping();
        } else {
          this.clients.delete(client);
        }
      }
    }, 20_000);
  }

  public broadcast(event: WSServerEvent): void {
    const serialized = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  private safeSend(socket: WebSocket, payload: unknown): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }

  public close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.unsubscribeEngine) {
      this.unsubscribeEngine();
      this.unsubscribeEngine = null;
    }
    this.wss.close();
  }
}
