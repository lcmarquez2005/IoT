/**
 * Cliente WebSocket seguro (WSS) basado directamente en la implementación de Práctica 5.4
 * con reconexión controlada, soporte opcional de token y filtrado estricto por vehículo.
 */

export type RawWsStatus = 'DISCONNECTED' | 'CONNECTING' | 'RECONNECTING' | 'CONNECTED' | 'ERROR';

export interface WsClientConfig {
  wsBaseUrl: string;
  vehicleId: number;
  authToken?: string;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  reconnectMaxAttempts?: number;
  heartbeatMs?: number;
  onStatusChange?: ((status: RawWsStatus) => void) | null;
  onEvent?: ((payload: any) => void) | null;
  onDisconnectError?: ((reason: string) => void) | null;
  onLog?: ((level: string, message: string) => void) | null;
}

const NON_RETRYABLE_CLOSE_CODES = new Set([4001, 4003, 4004]);

export class WsClient {
  wsBaseUrl: string;
  vehicleId: number;
  authToken: string;
  reconnectBaseMs: number;
  reconnectMaxMs: number;
  reconnectMaxAttempts: number;
  heartbeatMs: number;
  onStatusChange: ((status: RawWsStatus) => void) | null;
  onEvent: ((payload: any) => void) | null;
  onDisconnectError: ((reason: string) => void) | null;
  onLog: ((level: string, message: string) => void) | null;

  socket: WebSocket | null = null;
  status: RawWsStatus = 'DISCONNECTED';
  manualClose = false;
  reconnectAttempts = 0;
  reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor({
    wsBaseUrl,
    vehicleId = 1,
    authToken = '',
    reconnectBaseMs = 2000,
    reconnectMaxMs = 30000,
    reconnectMaxAttempts = 6,
    heartbeatMs = 15000,
    onStatusChange = null,
    onEvent = null,
    onDisconnectError = null,
    onLog = null,
  }: WsClientConfig) {
    this.wsBaseUrl = String(wsBaseUrl || '').replace(/\/+$/, '');
    this.vehicleId = Number(vehicleId);
    this.authToken = String(authToken || '').trim();
    this.reconnectBaseMs = reconnectBaseMs;
    this.reconnectMaxMs = reconnectMaxMs;
    this.reconnectMaxAttempts = reconnectMaxAttempts;
    this.heartbeatMs = heartbeatMs;
    this.onStatusChange = onStatusChange;
    this.onEvent = onEvent;
    this.onDisconnectError = onDisconnectError;
    this.onLog = onLog;
  }

  updateSettings({
    wsBaseUrl,
    vehicleId,
    authToken,
  }: {
    wsBaseUrl?: string;
    vehicleId?: number;
    authToken?: string;
  }) {
    const normalizedBase = wsBaseUrl !== undefined ? String(wsBaseUrl).replace(/\/+$/, '') : undefined;
    const normalizedToken = authToken !== undefined ? String(authToken || '').trim() : undefined;
    const changed =
      (normalizedBase !== undefined && normalizedBase !== this.wsBaseUrl) ||
      (vehicleId !== undefined && Number(vehicleId) !== this.vehicleId) ||
      (normalizedToken !== undefined && normalizedToken !== this.authToken);

    if (normalizedBase !== undefined) this.wsBaseUrl = normalizedBase;
    if (vehicleId !== undefined) this.vehicleId = Number(vehicleId);
    if (normalizedToken !== undefined) this.authToken = normalizedToken;

    if (changed && this.socket) {
      this.disconnect();
      this.connect();
    }
  }

  buildUrl(): string {
    const base = `${this.wsBaseUrl}/ws/${this.vehicleId}`;
    return this.authToken ? `${base}?token=${encodeURIComponent(this.authToken)}` : base;
  }

  connect() {
    this.clearTimers();
    this.manualClose = false;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      if (this.socket.readyState === WebSocket.OPEN && this.status !== 'CONNECTED') {
        this._setStatus('CONNECTED');
      }
      return;
    }

    const url = this.buildUrl();
    this._setStatus(this.reconnectAttempts > 0 ? 'RECONNECTING' : 'CONNECTING');
    this._emitLog('INFO', `Conectando WSS a ${this.wsBaseUrl}/ws/${this.vehicleId}`);

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
      this.socket = ws;
    } catch (err: any) {
      this._setStatus('ERROR');
      this._emitLog('ERROR', err?.message || 'No se pudo abrir WebSocket');
      this._scheduleReconnect();
      return;
    }

    ws.addEventListener('open', () => {
      if (this.socket !== ws) return;
      this.reconnectAttempts = 0;
      this._setStatus('CONNECTED');
      this._emitLog('INFO', 'Sesión WSS abierta (navegador ↔ AWS EC2)');
      this._startHeartbeat();
    });

    ws.addEventListener('message', (event) => {
      if (this.socket !== ws) return;
      this._handleMessage(event.data);
    });

    ws.addEventListener('error', () => {
      if (this.socket !== ws) return;
      this._emitLog('ERROR', `Error WSS en ${this.wsBaseUrl}/ws/${this.vehicleId}`);
    });

    ws.addEventListener('close', (event) => {
      if (this.socket !== ws) return;
      this._stopHeartbeat();
      this.socket = null;
      if (this.manualClose) {
        this._setStatus('DISCONNECTED');
        return;
      }
      this._setStatus('DISCONNECTED');
      const code = event.code || 1006;
      this._emitLog('WARN', `WSS desconectado (código ${code})`);
      if (typeof this.onDisconnectError === 'function') {
        this.onDisconnectError(`WSS desconectado (código ${code})`);
      }
      if (!NON_RETRYABLE_CLOSE_CODES.has(code)) {
        this._scheduleReconnect();
      } else {
        this._setStatus('ERROR');
        this._emitLog('ERROR', `Cierre WSS no reintentable (${code}): ${event.reason || 'acceso/vehículo'}`);
      }
    });
  }

  disconnect() {
    this.manualClose = true;
    this.clearTimers();
    if (this.socket) {
      const closingSocket = this.socket;
      this.socket = null;
      try {
        closingSocket.close(1000, 'Cierre manual');
      } catch {
        // Ignorar
      }
    }
    this._setStatus('DISCONNECTED');
  }

  private _handleMessage(raw: string) {
    let payload: any;
    try {
      payload = JSON.parse(raw);
    } catch {
      this._emitLog('WARN', 'Mensaje WSS no JSON ignorado');
      return;
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
    if (payload.id_vehiculo !== undefined && Number(payload.id_vehiculo) !== this.vehicleId) {
      return;
    }
    if (typeof this.onEvent === 'function') {
      this.onEvent(payload);
    }
  }

  private _scheduleReconnect() {
    if (this.manualClose) return;
    if (this.reconnectAttempts >= this.reconnectMaxAttempts) {
      this._setStatus('ERROR');
      this._emitLog('ERROR', 'Límite de reconexión WSS alcanzado');
      return;
    }
    const delay = Math.min(
      this.reconnectMaxMs,
      this.reconnectBaseMs * 2 ** this.reconnectAttempts,
    );
    this.reconnectAttempts += 1;
    this._setStatus('RECONNECTING');
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private _startHeartbeat() {
    this._stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        try {
          this.socket.send('ping');
        } catch {
          // Ignorar
        }
      }
    }, this.heartbeatMs);
  }

  private _stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this._stopHeartbeat();
  }

  private _setStatus(status: RawWsStatus) {
    this.status = status;
    if (typeof this.onStatusChange === 'function') {
      this.onStatusChange(status);
    }
  }

  private _emitLog(level: string, message: string) {
    if (typeof this.onLog === 'function') {
      this.onLog(level, message);
    }
  }
}
