import { useState, useEffect, useRef, useCallback } from 'react';
import { WSEventMessage } from '../types/vehicle';
import { getWsBaseUrl } from '../services/api';
import { WsClient, RawWsStatus } from '../services/wsClient';

export type WSStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export type WsEventListener = (payload: WSEventMessage, receivedAtMs: number) => void;
export type WsDisconnectListener = (reason: string) => void;

function mapRawStatus(raw: RawWsStatus): WSStatus {
  if (raw === 'CONNECTED') return 'connected';
  if (raw === 'CONNECTING' || raw === 'RECONNECTING') return 'connecting';
  if (raw === 'ERROR') return 'error';
  return 'disconnected';
}

export function useVehicleWebSocket(idVehiculo: number) {
  const [status, setStatus] = useState<WSStatus>('disconnected');
  const [rawStatus, setRawStatus] = useState<RawWsStatus>('DISCONNECTED');
  const [lastMessage, setLastMessage] = useState<WSEventMessage | null>(null);
  const [eventLogs, setEventLogs] = useState<WSEventMessage[]>([]);

  const clientRef = useRef<WsClient | null>(null);
  const eventListenersRef = useRef<Set<WsEventListener>>(new Set());
  const disconnectListenersRef = useRef<Set<WsDisconnectListener>>(new Set());

  const subscribeEvents = useCallback((listener: WsEventListener) => {
    eventListenersRef.current.add(listener);
    return () => {
      eventListenersRef.current.delete(listener);
    };
  }, []);

  const subscribeDisconnects = useCallback((listener: WsDisconnectListener) => {
    disconnectListenersRef.current.add(listener);
    return () => {
      disconnectListenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('IOT_AUTH_TOKEN') || '' : '';
    const wsBaseUrl = getWsBaseUrl();

    const client = new WsClient({
      wsBaseUrl,
      vehicleId: idVehiculo,
      authToken: token,
      onStatusChange: (nextRaw) => {
        setRawStatus(nextRaw);
        setStatus(mapRawStatus(nextRaw));
      },
      onEvent: (data: WSEventMessage) => {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        setLastMessage(data);
        if (data.evento !== 'ESTADO_INICIAL') {
          setEventLogs((prev) => [data, ...prev.slice(0, 99)]);
        }
        eventListenersRef.current.forEach((fn) => {
          try {
            fn(data, nowMs);
          } catch (err) {
            console.error('[WS Listener Error]:', err);
          }
        });
      },
      onDisconnectError: (reason) => {
        disconnectListenersRef.current.forEach((fn) => {
          try {
            fn(reason);
          } catch {
            // Ignorar
          }
        });
      },
    });

    clientRef.current = client;
    client.connect();

    const syncAuthAndSettings = () => {
      const nextToken = typeof window !== 'undefined' ? localStorage.getItem('IOT_AUTH_TOKEN') || '' : '';
      client.updateSettings({
        wsBaseUrl: getWsBaseUrl(),
        vehicleId: idVehiculo,
        authToken: nextToken,
      });
    };

    window.addEventListener('iot-auth-changed', syncAuthAndSettings);
    window.addEventListener('storage', syncAuthAndSettings);

    return () => {
      window.removeEventListener('iot-auth-changed', syncAuthAndSettings);
      window.removeEventListener('storage', syncAuthAndSettings);
      client.disconnect();
      if (clientRef.current === client) {
        clientRef.current = null;
      }
    };
  }, [idVehiculo]);

  const reconnect = useCallback(() => {
    const client = clientRef.current;
    if (!client) return;
    client.reconnectAttempts = 0;
    client.disconnect();
    client.connect();
  }, []);

  const clearLogs = useCallback(() => {
    setEventLogs([]);
  }, []);

  return {
    status,
    rawStatus,
    isConnected: status === 'connected',
    lastMessage,
    eventLogs,
    reconnect,
    clearLogs,
    subscribeEvents,
    subscribeDisconnects,
  };
}
