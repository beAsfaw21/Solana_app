import type { WSServerEvent } from '@pulse/shared';

export type WSConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export class PulseWSClient {
  private ws: WebSocket | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private closedManually = false;

  constructor(
    private readonly onEvent: (event: WSServerEvent) => void,
    private readonly onStateChange: (state: WSConnectionState) => void,
    private readonly onReconnectSync: () => void,
  ) {}

  public connect(): void {
    this.closedManually = false;
    this.openSocket(false);
  }

  private openSocket(isReconnect: boolean): void {
    if (this.closedManually) return;
    this.onStateChange(isReconnect ? 'reconnecting' : 'connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        const wasReconnect = this.reconnectAttempt > 0;
        this.reconnectAttempt = 0;
        this.onStateChange('connected');
        if (wasReconnect) {
          this.onReconnectSync();
        }
      };

      socket.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as WSServerEvent;
          if (parsed && typeof parsed.type === 'string') {
            this.onEvent(parsed);
          }
        } catch {
          // Ignore invalid payloads
        }
      };

      socket.onclose = () => {
        this.ws = null;
        if (!this.closedManually) {
          this.scheduleReconnect();
        } else {
          this.onStateChange('disconnected');
        }
      };

      socket.onerror = () => {
        socket.close();
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually) return;
    this.onStateChange('reconnecting');
    const delayMs = Math.min(15_000, 1000 * 2 ** this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.openSocket(true);
    }, delayMs);
  }

  public send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.onStateChange('disconnected');
  }
}
