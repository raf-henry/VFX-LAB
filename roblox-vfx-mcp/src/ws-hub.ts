import { WebSocketServer, WebSocket } from 'ws';

export type HubMessageHandler = (msg: Record<string, any>) => void;

/**
 * Shared WebSocket Hub / Peer Client on 127.0.0.1:<port>.
 * - First MCP process binds the WebSocketServer (Hub mode) and serves both
 *   the Angular simulator and any number of peer MCP processes (Claude, Antigravity, Cursor, etc.).
 * - Subsequent MCP processes detect EADDRINUSE and connect as peer clients to the Hub.
 * - If the Hub process exits, peers automatically promote or reconnect seamlessly.
 */
export class SharedVfxHub {
  private wss: WebSocketServer | null = null;
  private peerSocket: WebSocket | null = null;
  private browserClient: WebSocket | null = null;
  private readonly peerClients = new Set<WebSocket>();
  private readonly requestRoutes = new Map<string, WebSocket>();
  private lastStateMsg: string | null = null;
  private lastAnnotationsMsg: string | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(
    private readonly port: number,
    private readonly onMessage: HubMessageHandler
  ) {
    this.start();
  }

  getMode(): 'hub' | 'peer' | 'connecting' {
    if (this.wss) return 'hub';
    if (this.peerSocket && this.peerSocket.readyState === WebSocket.OPEN) return 'peer';
    return 'connecting';
  }

  private start(): void {
    if (this.closed) return;
    const server = new WebSocketServer({ port: this.port, host: '127.0.0.1' });

    server.once('listening', () => {
      this.wss = server;
      console.error(`[MCP-WS] Hub WebSocket ativo em ws://127.0.0.1:${this.port} (aceita simulador + múltiplos MCPs).`);
    });

    server.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        try { server.close(); } catch { /* ignore */ }
        this.wss = null;
        this.connectAsPeer();
      } else {
        console.error(`[MCP-WS] Erro no Hub WebSocket: ${err.message}`);
      }
    });

    server.on('connection', (ws) => {
      let isPeer = false;
      if (!this.browserClient) {
        this.browserClient = ws;
      }

      ws.on('message', (raw) => {
        const text = raw.toString();
        let msg: Record<string, any>;
        try {
          msg = JSON.parse(text);
        } catch {
          return;
        }

        // Peer MCP handshake
        if (msg.type === 'MCP_PEER_HELLO') {
          isPeer = true;
          if (this.browserClient === ws) this.browserClient = null;
          this.peerClients.add(ws);
          console.error(`[MCP-WS] Peer MCP conectado (${this.peerClients.size} peers ativos).`);
          if (this.lastStateMsg) ws.send(this.lastStateMsg);
          if (this.lastAnnotationsMsg) ws.send(this.lastAnnotationsMsg);
          return;
        }

        // Peer MCP sending a command intended for the browser simulator
        if (isPeer && msg.type === 'MCP_PEER_CMD' && msg.payload) {
          const payload = msg.payload as Record<string, any>;
          if (typeof payload.requestId === 'string') {
            this.requestRoutes.set(payload.requestId, ws);
          }
          // Sync state changes to Hub and other peers as well
          if (payload.type === 'SET_LAYERS' && Array.isArray(payload.layers)) {
            const syncText = JSON.stringify({ type: 'STATE_SYNC', layers: payload.layers });
            this.lastStateMsg = syncText;
            this.onMessage({ type: 'STATE_SYNC', layers: payload.layers });
            for (const p of this.peerClients) {
              if (p !== ws && p.readyState === WebSocket.OPEN) p.send(syncText);
            }
          }
          const delivered = this.sendDirectToBrowser(payload);
          if (!delivered && typeof payload.requestId === 'string') {
            this.requestRoutes.delete(payload.requestId);
            ws.send(JSON.stringify({
              type: 'MCP_PEER_ERROR',
              requestId: payload.requestId,
              error: 'Simulador desconectado. Abra http://localhost:4200 no navegador.',
            }));
          }
          return;
        }

        // Otherwise this connection is the Angular browser simulator
        if (!isPeer) {
          if (this.browserClient !== ws) {
            this.browserClient = ws;
            console.error('[MCP-WS] Simulador Angular conectado ao Hub.');
          }

          if (msg.type === 'STATE_SYNC') {
            this.lastStateMsg = text;
            this.onMessage(msg);
            this.broadcastToPeers(text);
            return;
          }
          if (msg.type === 'ANNOTATIONS_SYNC') {
            this.lastAnnotationsMsg = text;
            this.onMessage(msg);
            this.broadcastToPeers(text);
            return;
          }

          // Route response back to originating peer MCP if it came from a peer
          if (typeof msg.requestId === 'string' && this.requestRoutes.has(msg.requestId)) {
            const targetPeer = this.requestRoutes.get(msg.requestId)!;
            this.requestRoutes.delete(msg.requestId);
            if (targetPeer.readyState === WebSocket.OPEN) {
              targetPeer.send(text);
            }
            return;
          }

          // Local Hub request
          this.onMessage(msg);
        }
      });

      ws.on('close', () => {
        if (isPeer) {
          this.peerClients.delete(ws);
          for (const [reqId, peer] of this.requestRoutes.entries()) {
            if (peer === ws) this.requestRoutes.delete(reqId);
          }
          console.error(`[MCP-WS] Peer MCP desconectado (${this.peerClients.size} peers ativos).`);
        } else if (this.browserClient === ws) {
          this.browserClient = null;
          console.error('[MCP-WS] Simulador Angular desconectado do Hub.');
        }
      });
    });
  }

  private connectAsPeer(): void {
    if (this.closed) return;
    console.error(`[MCP-WS] Porta ${this.port} já em uso — conectando como Peer MCP compartilhado.`);
    const ws = new WebSocket(`ws://127.0.0.1:${this.port}`);
    this.peerSocket = ws;

    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'MCP_PEER_HELLO' }));
      console.error(`[MCP-WS] Conectado ao Hub compartilhado em ws://127.0.0.1:${this.port}.`);
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        this.onMessage(msg);
      } catch {
        // ignore malformed
      }
    });

    ws.on('close', () => {
      if (this.peerSocket === ws) this.peerSocket = null;
      this.scheduleFailover();
    });

    ws.on('error', () => {
      // close event will trigger failover
    });
  }

  private scheduleFailover(): void {
    if (this.closed || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.start();
    }, 1000);
  }

  private broadcastToPeers(rawText: string): void {
    for (const peer of this.peerClients) {
      if (peer.readyState === WebSocket.OPEN) {
        peer.send(rawText);
      }
    }
  }

  private sendDirectToBrowser(payload: Record<string, unknown>): boolean {
    if (!this.browserClient || this.browserClient.readyState !== WebSocket.OPEN) return false;
    this.browserClient.send(JSON.stringify(payload));
    return true;
  }

  sendToSimulator(payload: Record<string, unknown>): boolean {
    if (this.wss) {
      // Hub mode
      if (payload.type === 'SET_LAYERS' && Array.isArray(payload.layers)) {
        const syncText = JSON.stringify({ type: 'STATE_SYNC', layers: payload.layers });
        this.lastStateMsg = syncText;
        this.broadcastToPeers(syncText);
      }
      return this.sendDirectToBrowser(payload);
    }
    if (this.peerSocket && this.peerSocket.readyState === WebSocket.OPEN) {
      // Peer mode: forward through Hub
      this.peerSocket.send(JSON.stringify({ type: 'MCP_PEER_CMD', payload }));
      return true;
    }
    return false;
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.peerSocket?.close();
    this.wss?.close();
  }
}
