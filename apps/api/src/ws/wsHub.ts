import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { ExchangeMarketDataService } from '../services/exchangeMarketData.js';
import type { MarketEngine } from '../services/marketEngine.js';
import type { PythOracleService } from '../services/pythOracle.js';
import {
  klineSubscribeSchema,
  type WSServerEvent,
} from '../../../../packages/shared/src/index.js';

export class PulseWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly clients = new Set<WebSocket>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private unsubscribeEngine: (() => void) | null = null;
  private unsubscribeExchangeKline: (() => void) | null = null;
  private unsubscribeExchangeStatus: (() => void) | null = null;

  constructor(
    httpServer: HttpServer,
    private readonly engine: MarketEngine,
    private readonly oracle: PythOracleService,
    private readonly exchangeData?: ExchangeMarketDataService,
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
          exchangeHealth: this.exchangeData?.getHealth(),
        },
      };
      this.safeSend(socket, initPayload);

      socket.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            assetSymbol?: string;
            timeframe?: string;
          };
          if (msg.type === 'ping') {
            this.safeSend(socket, { type: 'pong', serverTime: Date.now() });
          } else if (msg.type === 'sync:request') {
            this.safeSend(socket, {
              type: 'sync:init',
              payload: {
                serverTime: Date.now(),
                prices: this.oracle.getLatestSnapshot(),
                stats: this.engine.getPlatformStats(),
                exchangeHealth: this.exchangeData?.getHealth(),
              },
            });
          } else if (msg.type === 'subscribe:kline' && this.exchangeData) {
            const parsed = klineSubscribeSchema.safeParse({
              assetSymbol: msg.assetSymbol,
              timeframe: msg.timeframe,
            });
            if (parsed.success) {
              this.exchangeData.ensureKlineStream(
                parsed.data.assetSymbol,
                parsed.data.timeframe,
              );
            }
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

    if (this.exchangeData) {
      this.unsubscribeExchangeKline = this.exchangeData.onKline((ev) => {
        this.broadcast({
          type: 'exchange:kline',
          payload: {
            ...ev,
            serverTime: Date.now(),
          },
        });
      });
      this.unsubscribeExchangeStatus = this.exchangeData.onStatus((status) => {
        this.broadcast({
          type: 'exchange:status',
          payload: status,
        });
      });
    }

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
    if (this.unsubscribeExchangeKline) {
      this.unsubscribeExchangeKline();
      this.unsubscribeExchangeKline = null;
    }
    if (this.unsubscribeExchangeStatus) {
      this.unsubscribeExchangeStatus();
      this.unsubscribeExchangeStatus = null;
    }
    for (const client of this.clients) {
      client.terminate();
    }
    this.clients.clear();
    this.wss.close();
  }
}
