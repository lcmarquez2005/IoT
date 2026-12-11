import React, { useEffect, useRef, useState } from 'react';
import { Box, RefreshCw, RotateCcw, Radio } from 'lucide-react';
import { WSEventMessage, formatCommandName } from '../types/vehicle';
import { WSStatus, WsEventListener } from '../hooks/useVehicleWebSocket';
import { TwinMotionController } from '../twin/twin-motion';
import { createTwinViewport, CameraPreset, TwinViewportHandle } from '../twin/twin-model';

interface MonitoringTwinPanelProps {
  isActive: boolean;
  vehiculoId: number;
  wsStatus: WSStatus;
  lastWsMessage: WSEventMessage | null;
  subscribeWsEvents?: (listener: WsEventListener) => () => void;
}

export const MonitoringTwinPanel: React.FC<MonitoringTwinPanelProps> = ({
  isActive,
  vehiculoId,
  wsStatus,
  lastWsMessage,
  subscribeWsEvents,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<TwinViewportHandle | null>(null);
  const motionRef = useRef<TwinMotionController>(new TwinMotionController());
  const seenKeysRef = useRef<Set<string>>(new Set());
  const isActiveRef = useRef(isActive);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fps, setFps] = useState(60);
  const [clonedLabel, setClonedLabel] = useState<string>('En espera de eventos WSS...');
  const [telemetryHud, setTelemetryHud] = useState<string>(
    'x: 0.000 m · z: 0.000 m · rumbo: 0° · torreta: 0° · brazo: -39° · antebrazo: +73° · pala: +32° · LED: OFF',
  );

  useEffect(() => {
    isActiveRef.current = isActive;
    if (isActive) {
      requestAnimationFrame(() => viewportRef.current?.resize());
    }
  }, [isActive]);

  // Resetear pose al cambiar de vehículo
  useEffect(() => {
    motionRef.current.resetVisualPose();
    seenKeysRef.current.clear();
    setClonedLabel('En espera de eventos WSS...');
  }, [vehiculoId]);

  const applyWsPayload = (payload: WSEventMessage | null, receivedAtMs: number) => {
    if (!payload || Number(payload.id_vehiculo) !== vehiculoId) return;

    const eventType = String(payload.evento || '').trim();
    const dedupKey = [
      eventType,
      payload.id_vehiculo ?? '',
      payload.id_comando ?? '',
      payload.codigo ?? '',
      payload.id_demo ?? '',
      payload.paso_actual ?? '',
      payload.orden ?? '',
      payload.timestamp ?? '',
      payload.fecha_actualizacion ?? '',
    ].join('|');

    if (seenKeysRef.current.has(dedupKey)) return;
    seenKeysRef.current.add(dedupKey);
    if (seenKeysRef.current.size > 120) {
      const first = seenKeysRef.current.values().next().value;
      if (first) seenKeysRef.current.delete(first);
    }

    if (eventType === 'ESTADO_INICIAL') {
      const cmd = formatCommandName(payload.comando, payload.codigo);
      setClonedLabel(`Estado inicial: ${cmd} (sin replay)`);
      return;
    }

    if (eventType === 'DEMO_INICIO') {
      setClonedLabel(`Iniciando DEMO: ${payload.demo || 'Rutina'}`);
      return;
    }

    if (eventType === 'DEMO_FIN' || eventType === 'DEMO_CANCELADA' || eventType === 'DEMO_ERROR') {
      motionRef.current.applyCommand({ codigo: 9, source: `MON:${eventType}`, nowMs: receivedAtMs });
      setClonedLabel(`DETENER (${eventType})`);
      return;
    }

    if (eventType === 'MOVIMIENTO_INDIVIDUAL' || eventType === 'DEMO_MOVIMIENTO') {
      const codigo = Number(payload.codigo);
      if (!Number.isInteger(codigo)) return;
      const displayCmd = formatCommandName(payload.comando, codigo);
      const durationMs =
        eventType === 'DEMO_MOVIMIENTO' && Number.isFinite(Number(payload.duracion_ms))
          ? Number(payload.duracion_ms)
          : codigo >= 1 && codigo <= 8
          ? 1800
          : null;

      motionRef.current.applyCommand({
        codigo,
        nombre: displayCmd,
        durationMs,
        source: `MON:${eventType}`,
        nowMs: receivedAtMs,
      });
      setClonedLabel(`${displayCmd} [${codigo}] · ${payload.origen || eventType}`);
    }
  };

  const applyWsPayloadRef = useRef<(payload: WSEventMessage | null, receivedAtMs: number) => void>(() => {});
  applyWsPayloadRef.current = applyWsPayload;

  // Suscripción en tiempo real al flujo WSS compartido
  useEffect(() => {
    if (!subscribeWsEvents) return undefined;
    return subscribeWsEvents((payload, receivedAtMs) => {
      applyWsPayloadRef.current(payload, receivedAtMs);
    });
  }, [subscribeWsEvents]);

  // Respaldo si llega por prop lastWsMessage
  useEffect(() => {
    if (lastWsMessage) {
      applyWsPayloadRef.current(lastWsMessage, performance.now());
    }
  }, [lastWsMessage]);

  // Montar visor 3D Three.js y loop de animación
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let viewport: TwinViewportHandle | null = null;
    try {
      viewport = createTwinViewport(container);
      viewport.model.applyPose(motionRef.current.pose);
      viewportRef.current = viewport;
      setLoading(false);
      setError(null);
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || 'WebGL no disponible');
      return;
    }

    const resizeObs = new ResizeObserver(() => {
      viewport?.resize();
    });
    resizeObs.observe(container);

    let rafId = 0;
    let lastFrameMs = performance.now();
    let fpsFrames = 0;
    let fpsWindowStartMs = lastFrameMs;

    const animate = (nowMs: number) => {
      const dtSeconds = Math.max(0, (nowMs - lastFrameMs) / 1000);
      lastFrameMs = nowMs;

      const snapshot = motionRef.current.step(dtSeconds, nowMs);
      if (viewport && isActiveRef.current) {
        viewport.model.applyPose(snapshot, nowMs);
        viewport.render();
      }

      fpsFrames += 1;
      if (nowMs - fpsWindowStartMs >= 500) {
        const nextFps = Math.round((fpsFrames * 1000) / (nowMs - fpsWindowStartMs));
        fpsFrames = 0;
        fpsWindowStartMs = nowMs;
        const deg = (r: number) => Math.round((r * 180) / Math.PI);
        setFps(nextFps);
        setTelemetryHud(
          `x: ${snapshot.x.toFixed(3)} m · z: ${snapshot.z.toFixed(3)} m · rumbo: ${deg(snapshot.heading)}° · ` +
            `torreta: ${deg(snapshot.turretY)}° · brazo: ${deg(snapshot.boomX)}° · ` +
            `antebrazo: ${deg(snapshot.stickX)}° · pala: ${deg(snapshot.bucketX)}° · ` +
            `LED: ${snapshot.lightOn ? 'ON' : 'OFF'} · Música: ${snapshot.musicOn ? 'ON' : 'OFF'}`,
        );
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      viewport?.dispose();
      viewportRef.current = null;
    };
  }, []);

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl backdrop-blur-md space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="p-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
            <Box className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white tracking-tight flex items-center gap-2">
              Gemelo Digital 3D — Espejo en Tiempo Real
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-950 text-emerald-400 border border-slate-800">
                {fps} FPS
              </span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Replica automáticamente cada movimiento recibido por WebSocket (WSS) desde el modelo físico.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
              wsStatus === 'connected'
                ? 'bg-emerald-950/80 text-emerald-400 border-emerald-500/30'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            <Radio className="w-2.5 h-2.5" />
            {wsStatus === 'connected' ? 'Clonando WSS en vivo' : 'WSS Desconectado'}
          </span>

          <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
            {(
              [
                ['iso', '45°'],
                ['front', 'Frente'],
                ['back', 'Atrás'],
                ['top', 'Arriba'],
              ] as Array<[CameraPreset, string]>
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                onClick={() => viewportRef.current?.setCameraPreset(preset)}
                className="px-2 py-1 rounded text-[11px] font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              motionRef.current.resetVisualPose();
              viewportRef.current?.setCameraPreset('iso');
            }}
            title="Restablecer pose visual y cámara del espejo 3D"
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </div>

      <div className="relative w-full h-[270px] sm:h-[330px] rounded-xl overflow-hidden border border-slate-800 bg-slate-950">
        <div ref={containerRef} className="w-full h-full" aria-label="Gemelo Digital 3D de Monitoreo" />

        {(loading || error) && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 z-10 text-xs font-mono text-slate-300 gap-2">
            {error ? (
              <span className="text-rose-400">Error visor 3D: {error}</span>
            ) : (
              <>
                <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                <span>Iniciando Gemelo Digital de monitoreo...</span>
              </>
            )}
          </div>
        )}

        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 pointer-events-none z-10">
          <div className="px-2.5 py-1 rounded-full bg-slate-950/85 border border-amber-500/40 text-[11px] text-amber-300 font-semibold backdrop-blur-sm w-fit">
            Movimiento clonado: {clonedLabel}
          </div>
        </div>

        <div className="absolute bottom-2.5 left-2.5 right-2.5 px-3 py-1.5 rounded-lg bg-slate-950/85 border border-slate-800 text-[11px] font-mono text-slate-300 pointer-events-none z-10 backdrop-blur-sm truncate">
          {telemetryHud}
        </div>
      </div>
    </div>
  );
};
