import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Box,
  ShieldAlert,
  OctagonX,
  RefreshCw,
  RotateCcw,
  Download,
  Maximize2,
  Minimize2,
  Gamepad2,
  Hand,
  Compass,
  Mic,
  Terminal,
  Trash2,
  Camera,
  CameraOff,
  Crosshair,
  Check,
  X,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Radio,
  Cpu,
  Wifi,
} from 'lucide-react';
import { VirtualJoystick } from './VirtualJoystick';
import { ArmControls } from './ArmControls';
import { CenterConsole } from './CenterConsole';
import { useKeyboardControls } from '../hooks/useKeyboardControls';
import { useGamepadControls } from '../hooks/useGamepadControls';
import { WSStatus, WsEventListener, WsDisconnectListener } from '../hooks/useVehicleWebSocket';
import { WSEventMessage } from '../types/vehicle';
import {
  DEFAULT_CV_CONFIG,
  DEFAULT_SENSOR_CONFIG,
  loadPersistedTwinSettings,
  savePersistedTwinSettings,
} from '../twin/config';
import { TwinMotionController } from '../twin/twin-motion';
import { createTwinViewport, CameraPreset, TwinViewportHandle } from '../twin/twin-model';
import { TwinApiClient } from '../twin/api-client';
import { TwinSyncManager, TwinSyncSnapshot, TwinMode, DEFAULT_LOCAL_DEMO_SEQUENCE } from '../twin/twin-sync';
import { CONTROL_SOURCES, ControlArbiter, ControlSource, VoiceProposal } from '../twin/control-arbiter';
import { CameraManager } from '../twin/camera';
import { HandTracker } from '../twin/hand-tracker';
import { DEFAULT_CALIBRATION, CvCalibration, createCalibrationFromHands, evaluateHandsFrame } from '../twin/gesture-engine';
import { SensorManager, SensorReadingPayload } from '../twin/sensor-manager';
import { createCalibrationSnapshot, evaluateOrientationGesture, OrientationCalibration } from '../twin/orientation-engine';
import { createShakeDetector } from '../twin/shake-engine';
import { AudioManager } from '../twin/audio-manager';
import { AiClient } from '../twin/ai-client';

interface DigitalTwinViewProps {
  isActive: boolean;
  vehiculoId: number;
  wsStatus: WSStatus;
  apiHealthy: boolean | null;
  keyboardEnabled: boolean;
  subscribeWsEvents: (listener: WsEventListener) => () => void;
  subscribeWsDisconnects: (listener: WsDisconnectListener) => () => void;
  lastWsMessage: WSEventMessage | null;
}

interface LogEntry {
  id: number;
  time: string;
  level: string;
  message: string;
}

export const DigitalTwinView: React.FC<DigitalTwinViewProps> = ({
  isActive,
  vehiculoId,
  wsStatus,
  apiHealthy,
  keyboardEnabled,
  subscribeWsEvents,
  subscribeWsDisconnects,
  lastWsMessage,
}) => {
  const initialSettingsRef = useRef(loadPersistedTwinSettings(vehiculoId));
  const [voiceBaseUrl, setVoiceBaseUrl] = useState(initialSettingsRef.current.voiceBaseUrl);
  const [voiceToken, setVoiceToken] = useState(initialSettingsRef.current.voiceToken);
  const [showAuxConfig, setShowAuxConfig] = useState(false);

  // Refs de motores 5.4
  const motionRef = useRef<TwinMotionController>(new TwinMotionController());
  const apiClientRef = useRef<TwinApiClient>(
    new TwinApiClient({
      apiBaseUrl: initialSettingsRef.current.apiBaseUrl,
      vehicleId: vehiculoId,
      authToken: initialSettingsRef.current.authToken,
      guestToken: initialSettingsRef.current.guestToken,
    }),
  );
  const aiClientRef = useRef<AiClient>(
    new AiClient({
      voiceBaseUrl: initialSettingsRef.current.voiceBaseUrl,
      voiceToken: initialSettingsRef.current.voiceToken,
    }),
  );
  const syncManagerRef = useRef<TwinSyncManager | null>(null);
  const arbiterRef = useRef<ControlArbiter | null>(null);
  const viewportRef = useRef<TwinViewportHandle | null>(null);
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const controlFsRef = useRef<HTMLDivElement>(null);
  const nativeControlFsRef = useRef(false);
  const viewportElRef = useRef<HTMLDivElement>(null);

  // Estado UI Reactivo
  const [syncSnap, setSyncSnap] = useState<TwinSyncSnapshot | null>(null);
  const [activeSource, setActiveSource] = useState<ControlSource>(CONTROL_SOURCES.MANUAL);
  const [pendingProposal, setPendingProposal] = useState<VoiceProposal | null>(null);
  const [fps, setFps] = useState(60);
  const [telemetryHud, setTelemetryHud] = useState(
    'x: 0.000 m · z: 0.000 m · rumbo: 0° · torreta: 0° · brazo: -39° · antebrazo: +73° · pala: +32° · LED: OFF',
  );
  const [loading3d, setLoading3d] = useState(true);
  const [error3d, setError3d] = useState<string | null>(null);
  const [isStageFs, setIsStageFs] = useState(false);
  const [isControlFs, setIsControlFs] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const logSeqRef = useRef(0);

  // Estado CV (5.1)
  const cvVideoRef = useRef<HTMLVideoElement>(null);
  const cvCanvasRef = useRef<HTMLCanvasElement>(null);
  const cameraManagerRef = useRef(new CameraManager());
  const handTrackerRef = useRef(new HandTracker());
  const cvActiveRef = useRef(false);
  const cvCalRef = useRef<CvCalibration>(DEFAULT_CALIBRATION);
  const cvDwellCandidateRef = useRef<number | null>(null);
  const cvDwellSinceRef = useRef(0);
  const cvLossSinceRef = useRef<number | null>(null);
  const cvLastDispatchedRef = useRef<number | null>(null);
  const [cvActive, setCvActive] = useState(false);
  const [cvStatusText, setCvStatusText] = useState(
    'Cámara detenida. MediaPipe procesa 21 puntos localmente sin enviar video a la nube.',
  );

  // Estado Sensores (5.2)
  const sensorManagerRef = useRef<SensorManager | null>(null);
  const sensorCalRef = useRef<OrientationCalibration | null>(null);
  const sensorHoldRef = useRef(false);
  const sensorDwellCandidateRef = useRef<number | null>(null);
  const sensorDwellSinceRef = useRef(0);
  const sensorLastCmdRef = useRef(9);
  const sensorPulseUntilRef = useRef(0);
  const shakeDetectorRef = useRef(createShakeDetector(DEFAULT_SENSOR_CONFIG));
  const [sensorHoldActive, setSensorHoldActive] = useState(false);
  const [sensorReadout, setSensorReadout] = useState('α: 0.0° · β: 0.0° · γ: 0.0°');
  const [simBeta, setSimBeta] = useState(0);
  const [simGamma, setSimGamma] = useState(0);
  const [simAlpha, setSimAlpha] = useState(0);

  // Estado Voz IA (5.3)
  const voiceWaveformRef = useRef<HTMLCanvasElement>(null);
  const audioManagerRef = useRef<AudioManager | null>(null);
  const [voiceProvider, setVoiceProvider] = useState('gemini');
  const [voiceTimer, setVoiceTimer] = useState('0.0 s / 8.0 s');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voiceTextInput, setVoiceTextInput] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('—');
  const [voiceProposalStatus, setVoiceProposalStatus] = useState('Sin propuesta pendiente');

  const isActiveRef = useRef(isActive);
  useEffect(() => {
    isActiveRef.current = isActive;
    if (isActive) {
      requestAnimationFrame(() => viewportRef.current?.resize());
    }
  }, [isActive]);

  const appendLog = useCallback((level: string, message: string) => {
    const time = new Date().toLocaleTimeString('es-MX', { hour12: false });
    logSeqRef.current += 1;
    const id = logSeqRef.current;
    setLogs((prev) => [...prev.slice(-149), { id, time, level, message: String(message) }]);
  }, []);

  const stopCvMode = useCallback(() => {
    cvActiveRef.current = false;
    setCvActive(false);
    cvDwellCandidateRef.current = null;
    cvLossSinceRef.current = null;
    cvLastDispatchedRef.current = null;
    cameraManagerRef.current.stop();
    const canvas = cvCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setCvStatusText('Cámara cerrada.');
  }, []);

  const stopSensorsMode = useCallback(() => {
    sensorHoldRef.current = false;
    setSensorHoldActive(false);
    sensorLastCmdRef.current = 9;
    sensorManagerRef.current?.disableSensors();
  }, []);

  const drawVoiceWaveform = useCallback((samples: Uint8Array) => {
    const canvas = voiceWaveformRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas;
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const x = (i / Math.max(1, samples.length - 1)) * width;
      const y = (samples[i] / 255) * height;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, []);

  const handleVoiceResponse = useCallback(
    (res: any) => {
      const arbiter = arbiterRef.current;
      if (!arbiter) return;
      if (!res.ok) {
        setVoiceProposalStatus(`Error servicio IA: ${res.error}`);
        appendLog('ERROR', res.error);
        return;
      }
      const staged = arbiter.stageVoiceProposal(res.data);
      if (!staged.ok) {
        setVoiceTranscript(res.data?.transcripcion || '—');
        setVoiceProposalStatus(`Rechazado: ${staged.reason}`);
        appendLog('WARN', `Propuesta IA rechazada: ${staged.reason}`);
      } else if (staged.proposal) {
        setVoiceTranscript(`"${staged.proposal.transcripcion}"`);
        setVoiceProposalStatus(
          `${staged.proposal.codigo} (cód. ${staged.proposal.codigo_numerico}) · ${staged.proposal.duracion_ms} ms · ${staged.proposal.proveedor}`,
        );
      }
    },
    [appendLog],
  );

  const finishVoiceRecording = useCallback(async () => {
    const audioMgr = audioManagerRef.current;
    if (!audioMgr || !audioMgr.isRecording) return;
    setIsRecordingVoice(false);
    try {
      const { blob, mimeType, durationS, cancelled } = await audioMgr.stopRecording();
      if (cancelled || !blob) return;
      setVoiceProposalStatus('Interpretando audio con IA...');
      const res = await aiClientRef.current.interpretAudio({
        blob,
        mimeType,
        durationS,
        provider: voiceProvider,
      });
      handleVoiceResponse(res);
    } catch (err: any) {
      appendLog('ERROR', err?.message || 'Error deteniendo audio');
      setVoiceProposalStatus('Error grabando audio.');
    }
  }, [appendLog, handleVoiceResponse, voiceProvider]);

  const cancelVoiceMode = useCallback(() => {
    audioManagerRef.current?.cancelRecording();
    setIsRecordingVoice(false);
    arbiterRef.current?.discardVoiceProposal();
    setVoiceProposalStatus('Sin propuesta pendiente');
  }, []);

  // Inicializar SyncManager, Arbiter, SensorManager y AudioManager
  useEffect(() => {
    const syncManager = new TwinSyncManager({
      vehicleId: vehiculoId,
      motionController: motionRef.current,
      apiClient: apiClientRef.current,
      onStatusUpdate: (snap) => setSyncSnap(snap),
      onLog: appendLog,
    });
    syncManagerRef.current = syncManager;
    setSyncSnap(syncManager.getSnapshot());

    const arbiter = new ControlArbiter({
      initialSource: CONTROL_SOURCES.MANUAL,
      onDispatchCommand: async (cmd) => {
        const res = await syncManager.dispatchCommand(cmd);
        setSyncSnap(syncManager.getSnapshot());
        return res;
      },
      onSourceDeactivate: async (prev) => {
        if (prev === CONTROL_SOURCES.CV) stopCvMode();
        if (prev === CONTROL_SOURCES.SENSORES) stopSensorsMode();
        if (prev === CONTROL_SOURCES.VOZ_IA) cancelVoiceMode();
      },
      onStateChange: (snap) => {
        setActiveSource(snap.activeSource);
        setPendingProposal(snap.pendingVoiceProposal);
      },
      onLog: appendLog,
    });
    arbiterRef.current = arbiter;

    const handleSensorReading = (reading: SensorReadingPayload) => {
      if (arbiter.activeSource !== CONTROL_SOURCES.SENSORES) return;
      const nowMs = reading.timestampMs || performance.now();

      if (reading.orientationSample) {
        const o = reading.orientationSample;
        setSensorReadout(
          `α: ${(o.alpha ?? 0).toFixed(1)}° · β: ${(o.beta ?? 0).toFixed(1)}° · γ: ${(o.gamma ?? 0).toFixed(1)}°`,
        );
      }

      if (!sensorHoldRef.current) return;

      if (reading.motionSample && reading.orientationSample) {
        const shake = shakeDetectorRef.current.evaluate(
          reading.motionSample,
          reading.orientationSample,
          nowMs,
        );
        if (shake.triggered && shake.codigo && shake.commandName) {
          sensorPulseUntilRef.current = nowMs + DEFAULT_SENSOR_CONFIG.pulseDurationMs;
          arbiter.submitFromSource(CONTROL_SOURCES.SENSORES, {
            codigo: shake.codigo,
            nombre: shake.commandName,
            durationMs: DEFAULT_SENSOR_CONFIG.pulseDurationMs,
          });
          return;
        }
      }

      if (nowMs < sensorPulseUntilRef.current || !reading.orientationSample) return;

      const prevCmdName =
        sensorLastCmdRef.current === 9 ? null : String(sensorLastCmdRef.current);
      const evalOrient = evaluateOrientationGesture(
        reading.orientationSample,
        sensorCalRef.current,
        DEFAULT_SENSOR_CONFIG,
        prevCmdName,
        reading.screenAngle,
      );

      const candidateCode = evalOrient.codigo;
      if (candidateCode !== sensorDwellCandidateRef.current) {
        sensorDwellCandidateRef.current = candidateCode;
        sensorDwellSinceRef.current = nowMs;
      } else if (
        nowMs - sensorDwellSinceRef.current >= DEFAULT_SENSOR_CONFIG.dwellMs &&
        candidateCode !== sensorLastCmdRef.current
      ) {
        sensorLastCmdRef.current = candidateCode;
        arbiter.submitFromSource(CONTROL_SOURCES.SENSORES, {
          codigo: candidateCode,
          nombre: evalOrient.commandName,
          continuous: true,
        });
      }
    };

    sensorManagerRef.current = new SensorManager({
      onReading: handleSensorReading,
      onStatus: (st) => appendLog('INFO', `Sensores: ${st.label}`),
      onLog: ({ level, message }) => appendLog(level, message),
    });

    audioManagerRef.current = new AudioManager({
      onProgress: (elapsedS, maxS) => {
        setVoiceTimer(`${elapsedS.toFixed(1)} s / ${maxS.toFixed(1)} s`);
      },
      onAutoStop: () => finishVoiceRecording(),
      onWaveform: drawVoiceWaveform,
    });

    return () => {
      syncManager.cancelLocalDemo();
      stopCvMode();
      stopSensorsMode();
      audioManagerRef.current?.cancelRecording();
      handTrackerRef.current.close();
    };
  }, [appendLog, cancelVoiceMode, drawVoiceWaveform, finishVoiceRecording, stopCvMode, stopSensorsMode]);

  // Sincronizar vehiculoId y tokens de sesión
  useEffect(() => {
    const syncTokens = () => {
      const authToken = localStorage.getItem('IOT_AUTH_TOKEN') || '';
      const guestToken = localStorage.getItem('IOT_GUEST_TOKEN') || '';
      apiClientRef.current.updateSettings({
        vehicleId: vehiculoId,
        authToken,
        guestToken,
      });
    };
    syncTokens();
    syncManagerRef.current?.setVehicleId(vehiculoId);
    window.addEventListener('iot-auth-changed', syncTokens);
    return () => window.removeEventListener('iot-auth-changed', syncTokens);
  }, [vehiculoId]);

  // Sincronizar estado global AWS API & WSS
  useEffect(() => {
    const syncManager = syncManagerRef.current;
    if (!syncManager) return;
    syncManager.updateHealth({
      apiAvailable: Boolean(apiHealthy),
      wsConnected: wsStatus === 'connected',
    });
  }, [apiHealthy, wsStatus]);

  useEffect(() => {
    if (wsStatus === 'connected') {
      syncManagerRef.current?.handleWsReconnect();
    }
  }, [wsStatus]);

  useEffect(() => {
    const unsubEvents = subscribeWsEvents((payload, receivedAtMs) => {
      syncManagerRef.current?.handleWsEvent(payload, receivedAtMs);
    });
    const unsubDisconnects = subscribeWsDisconnects((reason) => {
      syncManagerRef.current?.handleWsDisconnect(reason);
    });
    return () => {
      unsubEvents();
      unsubDisconnects();
    };
  }, [subscribeWsEvents, subscribeWsDisconnects]);

  // Inicializar visor 3D Three.js + bucle requestAnimationFrame
  useEffect(() => {
    const container = viewportElRef.current;
    if (!container) return;

    let viewport: TwinViewportHandle | null = null;
    try {
      viewport = createTwinViewport(container);
      viewport.model.applyPose(motionRef.current.pose);
      viewportRef.current = viewport;
      setLoading3d(false);
      setError3d(null);
      appendLog('INFO', 'Modelo 3D articulado PBR (escala 1:64) inicializado.');
    } catch (err: any) {
      setLoading3d(false);
      setError3d(err?.message || 'WebGL no disponible');
      appendLog('ERROR', `No se pudo iniciar Three.js: ${err?.message}`);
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

    const processCvFrame = (nowMs: number) => {
      if (!cvActiveRef.current || arbiterRef.current?.activeSource !== CONTROL_SOURCES.CV) return;
      const videoEl = cvVideoRef.current;
      const canvasEl = cvCanvasRef.current;
      const detection = handTrackerRef.current.detectFrame(videoEl, nowMs, DEFAULT_CV_CONFIG.maxInferenceFps);
      if (!detection) return;

      const evaluation = evaluateHandsFrame({
        rawHands: detection,
        config: DEFAULT_CV_CONFIG,
        calibration: cvCalRef.current,
      });
      handTrackerRef.current.drawOverlay(canvasEl, videoEl, evaluation, {
        mirrorDisplay: DEFAULT_CV_CONFIG.mirrorDisplay,
      });

      if (evaluation.status === 'EMERGENCY_STOP') {
        cvDwellCandidateRef.current = null;
        cvLossSinceRef.current = null;
        if (cvLastDispatchedRef.current !== 9) {
          cvLastDispatchedRef.current = 9;
          arbiterRef.current?.submitFromSource(CONTROL_SOURCES.CV, { codigo: 9, nombre: 'DETENER' });
          setCvStatusText('DETENER prioritario (ambos puños cerrados).');
        }
        return;
      }

      if (evaluation.status === 'CANDIDATE' && evaluation.codigo !== null && evaluation.codigo !== 9) {
        cvLossSinceRef.current = null;
        if (cvDwellCandidateRef.current !== evaluation.codigo) {
          cvDwellCandidateRef.current = evaluation.codigo;
          cvDwellSinceRef.current = nowMs;
        } else if (
          nowMs - cvDwellSinceRef.current >= DEFAULT_CV_CONFIG.dwellMs &&
          cvLastDispatchedRef.current !== evaluation.codigo
        ) {
          cvLastDispatchedRef.current = evaluation.codigo;
          arbiterRef.current?.submitFromSource(CONTROL_SOURCES.CV, {
            codigo: evaluation.codigo,
            nombre: evaluation.commandName || '',
            continuous: true,
          });
          setCvStatusText(`Gesto confirmado: ${evaluation.commandName} (${evaluation.codigo})`);
        }
        return;
      }

      cvDwellCandidateRef.current = null;
      if (cvLastDispatchedRef.current !== null && cvLastDispatchedRef.current !== 9) {
        if (cvLossSinceRef.current === null) {
          cvLossSinceRef.current = nowMs;
        } else if (nowMs - cvLossSinceRef.current >= DEFAULT_CV_CONFIG.lossTimeoutMs) {
          cvLastDispatchedRef.current = 9;
          cvLossSinceRef.current = null;
          arbiterRef.current?.submitFromSource(CONTROL_SOURCES.CV, { codigo: 9, nombre: 'DETENER' });
          setCvStatusText('Reposo / pérdida de gesto → DETENER.');
        }
      } else {
        setCvStatusText(evaluation.status === 'NO_HANDS' ? 'Sin manos detectadas.' : 'Mano en reposo.');
      }
    };

    const animate = (nowMs: number) => {
      const dtSeconds = Math.max(0, (nowMs - lastFrameMs) / 1000);
      lastFrameMs = nowMs;

      if (cvActiveRef.current && arbiterRef.current?.activeSource === CONTROL_SOURCES.CV) {
        processCvFrame(nowMs);
      }

      const snapshot = motionRef.current.step(dtSeconds, nowMs);
      if (viewport && isActiveRef.current) {
        viewport.model.applyPose(snapshot, nowMs);
        viewport.render();
        syncManagerRef.current?.markFrameRendered(performance.now());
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
  }, [appendLog]);

  // Fullscreen del visor 3D, fullscreen del control móvil y seguridad al ocultar pestaña
  useEffect(() => {
    const onFs = () => {
      setIsStageFs(document.fullscreenElement === stageWrapperRef.current);
      if (nativeControlFsRef.current && !document.fullscreenElement) {
        nativeControlFsRef.current = false;
        setIsControlFs(false);
      }
    };
    const onVis = () => {
      if (document.hidden) {
        stopSensorsMode();
        arbiterRef.current?.submitFromSource(
          arbiterRef.current.activeSource,
          { codigo: 9, nombre: 'DETENER' },
        );
      }
    };
    const onKeyEsc = (e: KeyboardEvent) => {
      if (!isActiveRef.current) return;
      if (e.key === 'Escape') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        arbiterRef.current?.submitFromSource(
          arbiterRef.current.activeSource,
          { codigo: 9, nombre: 'DETENER' },
        );
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('keydown', onKeyEsc);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('keydown', onKeyEsc);
    };
  }, [stopSensorsMode]);

  // Manejadores de Control Manual (Joystick + Cruceta + Consola Central + Teclado)
  const handleManualCommand = useCallback((codigo: number, nombre: string) => {
    arbiterRef.current?.submitFromSource(CONTROL_SOURCES.MANUAL, { codigo, nombre });
  }, []);

  const handleManualStartContinuous = useCallback((codigo: number, nombre: string) => {
    arbiterRef.current?.submitFromSource(CONTROL_SOURCES.MANUAL, {
      codigo,
      nombre,
      continuous: true,
    });
  }, []);

  const handleManualStopContinuous = useCallback(() => {
    arbiterRef.current?.submitFromSource(CONTROL_SOURCES.MANUAL, {
      codigo: 9,
      nombre: 'DETENER',
    });
  }, []);

  useKeyboardControls({
    onCommand: handleManualCommand,
    onStartContinuous: handleManualStartContinuous,
    onStopContinuous: handleManualStopContinuous,
    enabled: isActive && keyboardEnabled && activeSource === CONTROL_SOURCES.MANUAL,
  });

  useGamepadControls({
    onCommand: handleManualCommand,
    onStartContinuous: handleManualStartContinuous,
    onStopContinuous: handleManualStopContinuous,
    enabled: isActive && activeSource === CONTROL_SOURCES.MANUAL,
  });

  // Acciones barra superior
  const handleModeChange = (mode: TwinMode) => {
    syncManagerRef.current?.setMode(mode);
  };

  const handleToggleRealArm = (checked: boolean) => {
    const syncManager = syncManagerRef.current;
    if (!syncManager) return;
    if (checked) {
      syncManager.armReal();
    } else {
      syncManager.disarmReal('Desarmado manual desde interruptor');
    }
  };

  const handleCheckAwsHealth = async () => {
    const healthRes = await apiClientRef.current.checkHealth();
    const catRes = await apiClientRef.current.fetchCatalog(vehiculoId);
    const apiOk = Boolean(healthRes.ok || catRes.ok);
    syncManagerRef.current?.updateHealth({ apiAvailable: apiOk });
    appendLog(
      apiOk ? 'INFO' : 'WARN',
      apiOk ? 'API AWS EC2 disponible.' : `API AWS no disponible: ${healthRes.error || catRes.error}`,
    );
  };

  const handlePriorityStop = () => {
    arbiterRef.current?.submitFromSource(activeSource, { codigo: 9, nombre: 'DETENER' });
  };

  // Acciones visor 3D
  const handleCameraPreset = (preset: CameraPreset) => {
    viewportRef.current?.setCameraPreset(preset);
  };

  const handleResetPose = () => {
    motionRef.current.resetVisualPose();
    appendLog('INFO', 'Pose visual del gemelo restablecida localmente (no es reset físico).');
  };

  const handleExportGlb = async () => {
    if (!viewportRef.current) return;
    try {
      const blob = await viewportRef.current.exportGLBBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'excavadora_1_64_gemelo_digital.glb';
      a.click();
      URL.revokeObjectURL(url);
      appendLog('INFO', `Modelo .GLB exportado (${(blob.size / 1024).toFixed(1)} KB).`);
    } catch (err: any) {
      appendLog('ERROR', `Error exportando GLB: ${err?.message}`);
    }
  };

  useEffect(() => {
    if (!isControlFs) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isControlFs]);

  useEffect(() => {
    if (!isActive || activeSource !== CONTROL_SOURCES.MANUAL) {
      if (nativeControlFsRef.current && document.fullscreenElement === controlFsRef.current) {
        document.exitFullscreen?.().catch(() => {});
      }
      nativeControlFsRef.current = false;
      setIsControlFs(false);
    }
  }, [isActive, activeSource]);

  const handleToggleStageFs = () => {
    const target = stageWrapperRef.current;
    if (!target) return;
    if (!document.fullscreenElement) {
      target.requestFullscreen?.().catch((err) => appendLog('WARN', `Fullscreen no disponible: ${err?.message}`));
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleEnterControlFs = () => {
    setIsControlFs(true);
    const target = controlFsRef.current;
    if (target && !document.fullscreenElement && typeof target.requestFullscreen === 'function') {
      target
        .requestFullscreen()
        .then(() => {
          nativeControlFsRef.current = true;
        })
        .catch(() => {
          nativeControlFsRef.current = false;
        });
    }
  };

  const handleExitControlFs = () => {
    setIsControlFs(false);
    if (nativeControlFsRef.current && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    nativeControlFsRef.current = false;
  };

  // Cambio de fuente (Exclusión mutua estricta)
  const handleSelectSource = async (next: ControlSource) => {
    await arbiterRef.current?.setActiveSource(next);
  };

  // Acciones CV (5.1)
  const handleStartCv = async () => {
    if (!cvVideoRef.current) return;
    try {
      setCvStatusText('Iniciando cámara y modelo MediaPipe (21 landmarks)...');
      await cameraManagerRef.current.start(cvVideoRef.current);
      await handTrackerRef.current.init(DEFAULT_CV_CONFIG);
      cvActiveRef.current = true;
      setCvActive(true);
      setCvStatusText('Cámara y MediaPipe activos. Mano abierta para reposo o gesto estable 250 ms.');
      appendLog('INFO', 'Visión por computadora activada.');
    } catch (err: any) {
      setCvStatusText(`Error cámara/MediaPipe: ${err?.message}`);
      appendLog('ERROR', err?.message || 'Error iniciando CV');
    }
  };

  const handleCalibrateCv = () => {
    const res = handTrackerRef.current.detectFrame(cvVideoRef.current, performance.now(), 30);
    if (res?.length) {
      cvCalRef.current = createCalibrationFromHands(res, DEFAULT_CV_CONFIG);
      setCvStatusText('Calibración neutral de manos registrada.');
      appendLog('INFO', 'Calibración neutral CV completada.');
    } else {
      appendLog('WARN', 'Coloca al menos una mano frente a la cámara para calibrar.');
    }
  };

  // Acciones Sensores (5.2)
  const handleEnableSensors = async () => {
    await sensorManagerRef.current?.enableSensors();
  };

  const handleCalibrateSensors = () => {
    const mgr = sensorManagerRef.current;
    if (mgr?.lastOrientation) {
      sensorCalRef.current = createCalibrationSnapshot(mgr.lastOrientation, mgr.getScreenAngle());
      appendLog('INFO', 'Postura neutral de giroscopio calibrada.');
    } else {
      sensorCalRef.current = createCalibrationSnapshot(
        { alpha: 0, beta: 0, gamma: 0, timestampMs: performance.now() },
        0,
      );
      appendLog('INFO', 'Calibración neutral aplicada en centro de simulador.');
    }
  };

  const pushSimulatorSample = (nextBeta: number, nextGamma: number, nextAlpha: number) => {
    if (!sensorCalRef.current) {
      sensorCalRef.current = createCalibrationSnapshot(
        { alpha: 0, beta: 0, gamma: 0, timestampMs: performance.now() },
        0,
      );
    }
    sensorManagerRef.current?.pushSimulatedReading({
      alpha: nextAlpha,
      beta: nextBeta,
      gamma: nextGamma,
    });
  };

  // Acciones Voz IA (5.3)
  const handleStartVoiceRecord = async () => {
    try {
      await audioManagerRef.current?.startRecording();
      setIsRecordingVoice(true);
      setVoiceProposalStatus('Grabando voz...');
    } catch (err: any) {
      appendLog('ERROR', err?.message || 'Error iniciando micrófono');
    }
  };

  const handleInterpretVoiceText = async () => {
    const text = voiceTextInput.trim();
    if (!text) return;
    setVoiceProposalStatus('Interpretando texto con IA...');
    const res = await aiClientRef.current.interpretText({ textInput: text, provider: voiceProvider });
    handleVoiceResponse(res);
  };

  const handleConfirmVoice = async () => {
    await arbiterRef.current?.confirmVoiceProposal();
    setVoiceProposalStatus('Propuesta confirmada y despachada.');
  };

  const handleDiscardVoice = () => {
    arbiterRef.current?.discardVoiceProposal();
    setVoiceProposalStatus('Propuesta descartada.');
  };

  const handleSaveAuxConfig = (e: React.FormEvent) => {
    e.preventDefault();
    aiClientRef.current.updateSettings({ voiceBaseUrl, voiceToken });
    savePersistedTwinSettings({ voiceBaseUrl });
    appendLog('INFO', 'Configuración del Servicio Auxiliar IA actualizada.');
    setShowAuxConfig(false);
  };

  const mode = syncSnap?.mode ?? 'DEMO';
  const realArmed = syncSnap?.realArmed ?? false;
  const demoCommand =
    syncSnap?.localDemoProgress?.comando ||
    (mode === 'REAL' && lastWsMessage?.evento === 'DEMO_MOVIMIENTO' ? lastWsMessage.comando || null : null);

  return (
    <div className="w-full space-y-4 animate-in fade-in duration-200">
      {/* Barra superior de Seguridad, Modo DEMO/REAL y STOP Prioritario */}
      <section
        className="bg-slate-900/85 border border-slate-800 rounded-2xl p-3.5 shadow-xl backdrop-blur-md"
        aria-label="Seguridad, modo de operación y parada de emergencia"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Selector DEMO / REAL y Switch Armado */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => handleModeChange('DEMO')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  mode === 'DEMO'
                    ? 'bg-cyan-500 text-slate-950 shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                DEMO (Local)
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('REAL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  mode === 'REAL'
                    ? 'bg-amber-500 text-black shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                REAL (AWS WSS)
              </button>
            </div>

            <label
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                mode !== 'REAL' || !syncSnap?.health.apiAvailable || !syncSnap?.health.wsConnected
                  ? 'bg-slate-950/60 border-slate-800 text-slate-500 cursor-not-allowed'
                  : realArmed
                  ? 'bg-rose-950/80 border-rose-500/50 text-rose-300 cursor-pointer'
                  : 'bg-slate-950 border-slate-700 text-slate-200 cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                checked={realArmed}
                disabled={mode !== 'REAL' || !syncSnap?.health.apiAvailable || !syncSnap?.health.wsConnected}
                onChange={(e) => handleToggleRealArm(e.target.checked)}
                className="accent-rose-500 w-3.5 h-3.5 cursor-pointer disabled:cursor-not-allowed"
              />
              <span>Armar envío REAL</span>
            </label>

            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono font-bold border ${
                mode === 'DEMO'
                  ? 'bg-cyan-950/70 text-cyan-300 border-cyan-500/30'
                  : realArmed
                  ? 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                  : 'bg-amber-950/70 text-amber-300 border-amber-500/30'
              }`}
            >
              <ShieldAlert className="w-3 h-3" />
              {mode === 'DEMO' ? 'REAL: BLOQUEADO (DEMO)' : realArmed ? 'REAL: ARMADO' : 'REAL: DESARMADO'}
            </span>
          </div>

          {/* Info de seguridad */}
          <p className="text-xs text-slate-400 flex-1 min-w-[220px]">
            {mode === 'DEMO' ? (
              <>
                <strong className="text-cyan-400">DEMO activo:</strong> simulación local sin tráfico físico.
              </>
            ) : (
              <>
                <strong className="text-amber-400">Modo REAL:</strong> verifica zona despejada, watchdog ESP32 y enlace WSS antes de armar.
              </>
            )}
          </p>

          {/* Comprobar + STOP prioritario */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCheckAwsHealth}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-cyan-300 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Comprobar AWS / WSS</span>
            </button>

            <button
              type="button"
              onClick={handlePriorityStop}
              aria-label="Detener inmediatamente (Escape)"
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-95 text-white text-xs font-extrabold tracking-wide shadow-lg shadow-rose-900/40 border border-rose-400/50 transition-all cursor-pointer"
            >
              <OctagonX className="w-4 h-4" />
              <span>DETENER (STOP · Esc)</span>
            </button>
          </div>
        </div>
      </section>

      {/* Grid Principal: Visor 3D (7 cols) + 4 Fuentes & Consola (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* COLUMNA IZQUIERDA: VISOR 3D DEL GEMELO DIGITAL */}
        <section
          className="xl:col-span-7 bg-slate-900/85 border border-slate-800 rounded-2xl p-3 sm:p-4 shadow-xl backdrop-blur-md space-y-3"
          aria-label="Visor tridimensional del gemelo digital"
        >
          {/* Cabecera del visor */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400">
                <Box className="w-4 h-4" />
              </div>
              <span className="text-sm font-bold text-white">Gemelo Digital 3D (Excavadora 1:64)</span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-950 text-emerald-400 border border-slate-800">
                {fps} FPS
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-950 text-cyan-400 border border-slate-800">
                Latencia WSS: {syncSnap?.lastWsLatencyMs !== null && syncSnap?.lastWsLatencyMs !== undefined ? `${syncSnap.lastWsLatencyMs} ms` : '-- ms'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                {(
                  [
                    ['iso', '45°'],
                    ['front', 'Frente'],
                    ['back', 'Atrás'],
                    ['left', 'Izq'],
                    ['right', 'Der'],
                    ['top', 'Arriba'],
                  ] as Array<[CameraPreset, string]>
                ).map(([preset, label]) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleCameraPreset(preset)}
                    className="px-2 py-1 rounded text-[11px] font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => handleCameraPreset('iso')}
                title="Restablece solo la cámara visual"
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
              >
                Reset vista
              </button>
              <button
                type="button"
                onClick={handleResetPose}
                title="Restablece la pose visual local del modelo"
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Pose
              </button>
              <button
                type="button"
                onClick={handleExportGlb}
                title="Exportar modelo jerárquico a .GLB"
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/30 text-[11px] font-semibold text-cyan-300 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                GLB
              </button>
              <button
                type="button"
                onClick={handleToggleStageFs}
                title="Pantalla completa del visor 3D"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-400 cursor-pointer"
              >
                {isStageFs ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Escena 3D Three.js */}
          <div
            ref={stageWrapperRef}
            className="relative w-full h-[340px] sm:h-[430px] xl:h-[490px] rounded-xl overflow-hidden border border-slate-800 bg-slate-950"
          >
            <div ref={viewportElRef} className="w-full h-full" aria-label="Escena 3D interactiva Three.js" />

            {(loading3d || error3d) && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 z-10 text-xs font-mono text-slate-300 gap-2">
                {error3d ? (
                  <span className="text-rose-400">Error cargando visor 3D: {error3d}</span>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                    <span>Cargando escena Three.js y geometría PBR...</span>
                  </>
                )}
              </div>
            )}

            {/* HUD superior izquierdo */}
            <div className="absolute top-2.5 left-2.5 flex flex-col gap-1.5 pointer-events-none z-10">
              <div className="px-2.5 py-1 rounded-full bg-slate-950/85 border border-slate-700/80 text-[11px] text-slate-200 backdrop-blur-sm w-fit">
                {syncSnap?.poseLabel || 'Pose estimada (simulación local DEMO)'}
              </div>
              <div className="px-2.5 py-1 rounded-full bg-slate-950/85 border border-amber-500/40 text-[11px] text-amber-300 font-semibold backdrop-blur-sm w-fit">
                Último comando: {syncSnap?.lastCommandLabel || 'DETENER (9)'}
              </div>
            </div>

            {/* HUD inferior de telemetría */}
            <div className="absolute bottom-2.5 left-2.5 right-2.5 px-3 py-1.5 rounded-lg bg-slate-950/85 border border-slate-800 text-[11px] font-mono text-slate-300 pointer-events-none z-10 backdrop-blur-sm truncate">
              {telemetryHud}
            </div>
          </div>

          {/* Trazabilidad independiente HTTP vs WSS vs Pose */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
              <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1">
                <Cpu className="w-3 h-3 text-emerald-400" />
                Aceptación HTTP (REST):
              </div>
              <div className="font-semibold text-slate-100 mt-1 break-words">
                {syncSnap?.httpTrace || 'Modo DEMO: sin tráfico físico'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
              <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1">
                <Wifi className="w-3 h-3 text-cyan-400" />
                Ejecución reportada WSS (EC2):
              </div>
              <div className="font-semibold text-slate-100 mt-1 break-words">
                {syncSnap?.wssTrace || 'Sin eventos aún'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800">
              <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1">
                <Radio className="w-3 h-3 text-amber-400" />
                Estado de Pose / Telemetría:
              </div>
              <div className="font-semibold text-amber-300 mt-1 break-words">
                {syncSnap?.telemetrySource || 'Sin sensores físicos (pose estimada)'}
              </div>
            </div>
          </div>
        </section>

        {/* COLUMNA DERECHA: 4 FUENTES DE CONTROL CENTRALIZADAS + CONSOLA */}
        <section className="xl:col-span-5 flex flex-col gap-4" aria-label="Fuentes de control y consola">
          <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-3 sm:p-4 shadow-xl backdrop-blur-md">
            {/* Pestañas de las 4 fuentes (Exclusión Mutua Estricta) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 mb-3">
              <button
                type="button"
                onClick={() => handleSelectSource(CONTROL_SOURCES.MANUAL)}
                className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeSource === CONTROL_SOURCES.MANUAL
                    ? 'bg-amber-500 text-black font-bold shadow'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>1. Manual</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectSource(CONTROL_SOURCES.CV)}
                className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeSource === CONTROL_SOURCES.CV
                    ? 'bg-amber-500 text-black font-bold shadow'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span>2. Gestos CV</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectSource(CONTROL_SOURCES.SENSORES)}
                className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeSource === CONTROL_SOURCES.SENSORES
                    ? 'bg-amber-500 text-black font-bold shadow'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>3. Giroscopio</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectSource(CONTROL_SOURCES.VOZ_IA)}
                className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeSource === CONTROL_SOURCES.VOZ_IA
                    ? 'bg-amber-500 text-black font-bold shadow'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>4. Voz IA</span>
              </button>
            </div>

            {/* PANEL 1: MANUAL — Control Remoto Original en versión adaptada compacta */}
            {activeSource === CONTROL_SOURCES.MANUAL && (
              <div
                ref={controlFsRef}
                className={
                  isControlFs
                    ? 'fixed inset-0 z-[100] bg-slate-950 flex flex-col justify-between p-3 gap-3 overflow-y-auto select-none'
                    : 'space-y-3'
                }
              >
                {isControlFs ? (
                  <div className="flex items-center justify-between shrink-0">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                      <Gamepad2 className="w-4 h-4" />
                      Control Manual
                    </span>
                    <button
                      type="button"
                      onClick={handleExitControlFs}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span>Salir</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex justify-end md:hidden">
                    <button
                      type="button"
                      onClick={handleEnterControlFs}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>Pantalla completa</span>
                    </button>
                  </div>
                )}

                <div
                  className={`grid grid-cols-2 gap-2 items-center justify-items-center bg-slate-950/60 border border-slate-800/80 rounded-xl p-2.5 ${
                    isControlFs ? 'flex-1' : ''
                  }`}
                >
                  <VirtualJoystick
                    compact
                    onCommand={handleManualCommand}
                    onStartContinuous={handleManualStartContinuous}
                    onStopContinuous={handleManualStopContinuous}
                    demoCommand={demoCommand}
                    disabled={Boolean(syncSnap?.localDemoRunning)}
                  />
                  <ArmControls
                    compact
                    onCommand={handleManualCommand}
                    onStartContinuous={handleManualStartContinuous}
                    onStopContinuous={handleManualStopContinuous}
                    demoCommand={demoCommand}
                    disabled={Boolean(syncSnap?.localDemoRunning)}
                  />
                </div>

                <CenterConsole
                  compact
                  hideHud
                  vehiculoId={vehiculoId}
                  onCommand={handleManualCommand}
                  demoProgress={
                    mode === 'DEMO'
                      ? syncSnap?.localDemoProgress || null
                      : lastWsMessage &&
                        (lastWsMessage.evento === 'DEMO_MOVIMIENTO' || lastWsMessage.evento === 'DEMO_INICIO')
                      ? {
                          demo: lastWsMessage.demo || 'Demo Activa',
                          pasoActual: lastWsMessage.paso_actual || 0,
                          totalMovimientos: lastWsMessage.total_movimientos || 0,
                          comando: lastWsMessage.comando,
                        }
                      : null
                  }
                  disabled={Boolean(syncSnap?.localDemoRunning)}
                  isLocalDemoMode={mode === 'DEMO'}
                  localDemoRunning={Boolean(syncSnap?.localDemoRunning)}
                  onStartLocalDemo={(demoName) =>
                    syncManagerRef.current?.startLocalDemoSequence(DEFAULT_LOCAL_DEMO_SEQUENCE, demoName)
                  }
                  onCancelLocalDemo={() => syncManagerRef.current?.cancelLocalDemo()}
                />
              </div>
            )}

            {/* PANEL 2: VISIÓN POR COMPUTADORA (5.1) */}
            {activeSource === CONTROL_SOURCES.CV && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleStartCv}
                    disabled={cvActive}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-black text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Iniciar cámara</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCvMode}
                    disabled={!cvActive}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <CameraOff className="w-3.5 h-3.5" />
                    <span>Cerrar</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCalibrateCv}
                    disabled={!cvActive}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-cyan-300 border border-cyan-500/30 text-xs font-semibold cursor-pointer"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Calibrar neutral</span>
                  </button>
                </div>

                <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-800 bg-slate-950">
                  <video
                    ref={cvVideoRef}
                    playsInline
                    muted
                    className="absolute inset-0 w-full h-full object-cover -scale-x-100"
                  />
                  <canvas
                    ref={cvCanvasRef}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-300 font-mono">
                  {cvStatusText}
                </div>
              </div>
            )}

            {/* PANEL 3: GIROSCOPIO Y ACELERÓMETRO (5.2) */}
            {activeSource === CONTROL_SOURCES.SENSORES && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleEnableSensors}
                    className="flex-1 px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    Activar sensores (HTTPS)
                  </button>
                  <button
                    type="button"
                    onClick={handleCalibrateSensors}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-cyan-500/30 text-cyan-300 text-xs font-semibold cursor-pointer"
                  >
                    Calibrar neutral
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      if (!sensorCalRef.current) {
                        handleCalibrateSensors();
                      }
                      sensorHoldRef.current = true;
                      setSensorHoldActive(true);
                    }}
                    onPointerUp={() => {
                      if (!sensorHoldRef.current) return;
                      sensorHoldRef.current = false;
                      setSensorHoldActive(false);
                      sensorLastCmdRef.current = 9;
                      arbiterRef.current?.submitFromSource(CONTROL_SOURCES.SENSORES, {
                        codigo: 9,
                        nombre: 'DETENER',
                      });
                    }}
                    onPointerCancel={() => {
                      sensorHoldRef.current = false;
                      setSensorHoldActive(false);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer touch-none select-none transition-colors ${
                      sensorHoldActive
                        ? 'bg-emerald-500 text-black border border-emerald-300'
                        : 'bg-amber-500 text-black border border-amber-400'
                    }`}
                  >
                    {sensorHoldActive ? 'Habilitación ACTIVA (suelta = STOP)' : 'Mantener para mover'}
                  </button>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-cyan-300">
                  {sensorReadout}
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-400">Simulador local en escritorio</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (sensorHoldRef.current) {
                            sensorPulseUntilRef.current = performance.now() + DEFAULT_SENSOR_CONFIG.pulseDurationMs;
                            arbiterRef.current?.submitFromSource(CONTROL_SOURCES.SENSORES, {
                              codigo: 5,
                              nombre: 'SUBIR_BRAZO',
                              durationMs: 500,
                            });
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-500/30 text-amber-300 text-[11px] font-semibold cursor-pointer"
                      >
                        Sacudir ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (sensorHoldRef.current) {
                            sensorPulseUntilRef.current = performance.now() + DEFAULT_SENSOR_CONFIG.pulseDurationMs;
                            arbiterRef.current?.submitFromSource(CONTROL_SOURCES.SENSORES, {
                              codigo: 6,
                              nombre: 'BAJAR_BRAZO',
                              durationMs: 500,
                            });
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-500/30 text-amber-300 text-[11px] font-semibold cursor-pointer"
                      >
                        Sacudir ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSimBeta(0);
                          setSimGamma(0);
                          setSimAlpha(0);
                          pushSimulatorSample(0, 0, 0);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[11px] font-semibold cursor-pointer"
                      >
                        Centro
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono text-slate-300">
                    <label className="flex flex-col gap-1">
                      <span>β Inclinación ({simBeta}°)</span>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        value={simBeta}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSimBeta(v);
                          pushSimulatorSample(v, simGamma, simAlpha);
                        }}
                        className="accent-amber-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span>γ Lateral ({simGamma}°)</span>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        value={simGamma}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSimGamma(v);
                          pushSimulatorSample(simBeta, v, simAlpha);
                        }}
                        className="accent-amber-500"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span>α Torreta ({simAlpha}°)</span>
                      <input
                        type="range"
                        min={-60}
                        max={60}
                        value={simAlpha}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSimAlpha(v);
                          pushSimulatorSample(simBeta, simGamma, v);
                        }}
                        className="accent-cyan-400"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* PANEL 4: IA POR VOZ (5.3) */}
            {activeSource === CONTROL_SOURCES.VOZ_IA && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={voiceProvider}
                    onChange={(e) => setVoiceProvider(e.target.value)}
                    aria-label="Proveedor de IA"
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                  >
                    <option value="gemini">Gemini (Multimodal directo)</option>
                    <option value="groq">Groq (Whisper + Chat JSON)</option>
                  </select>
                  <span className="text-xs font-mono text-slate-400">{voiceTimer}</span>
                </div>

                <canvas
                  ref={voiceWaveformRef}
                  width={480}
                  height={56}
                  aria-label="Onda de audio"
                  className="w-full h-14 rounded-xl border border-slate-800 bg-slate-950"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleStartVoiceRecord}
                    disabled={isRecordingVoice}
                    className="flex-1 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-black text-xs font-bold cursor-pointer"
                  >
                    Grabar voz
                  </button>
                  <button
                    type="button"
                    onClick={finishVoiceRecording}
                    disabled={!isRecordingVoice}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                  >
                    Finalizar
                  </button>
                  <button
                    type="button"
                    onClick={cancelVoiceMode}
                    disabled={!isRecordingVoice && !pendingProposal}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 border border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={200}
                    value={voiceTextInput}
                    onChange={(e) => setVoiceTextInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleInterpretVoiceText();
                    }}
                    placeholder="Texto respaldo: ej. sube el brazo"
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={handleInterpretVoiceText}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white cursor-pointer"
                  >
                    Interpretar
                  </button>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5">
                  <div className="text-[11px] text-slate-400">Propuesta IA (requiere confirmación explícita):</div>
                  <div className="font-semibold text-slate-100">{voiceTranscript}</div>
                  <div className="font-bold text-cyan-400 font-mono">{voiceProposalStatus}</div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleConfirmVoice}
                      disabled={!pendingProposal}
                      className="flex-1 flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-black text-xs font-bold cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirmar y ejecutar</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDiscardVoice}
                      disabled={!pendingProposal}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 border border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Descartar</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Consola de Eventos (con hora) */}
          <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-3 sm:p-4 shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
              <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                Consola de Eventos (con hora)
              </span>
              <button
                type="button"
                onClick={() => setLogs([])}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-300 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Limpiar</span>
              </button>
            </div>
            <div
              className="h-44 overflow-y-auto bg-slate-950 border border-slate-800/90 rounded-xl p-2.5 font-mono text-[11px] space-y-1"
              role="log"
              aria-live="polite"
            >
              {logs.length === 0 ? (
                <div className="text-slate-600 text-center py-8">Sin eventos registrados aún.</div>
              ) : (
                logs.map((entry) => (
                  <div key={entry.id} className="leading-snug break-words">
                    <span className="text-slate-500 mr-1.5">[{entry.time}]</span>
                    <span
                      className={`font-bold mr-1.5 ${
                        entry.level === 'ERROR'
                          ? 'text-rose-400'
                          : entry.level === 'WARN'
                          ? 'text-amber-400'
                          : 'text-cyan-400'
                      }`}
                    >
                      [{entry.level}]
                    </span>
                    <span className="text-slate-200">{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Configuración Auxiliar del Servicio de Voz IA */}
      <section className="bg-slate-900/85 border border-slate-800 rounded-2xl p-3 sm:p-4 shadow-xl backdrop-blur-md">
        <button
          type="button"
          onClick={() => setShowAuxConfig(!showAuxConfig)}
          className="w-full flex items-center justify-between text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            Configuración Auxiliar del Servicio de Voz IA (5.3)
          </span>
          {showAuxConfig ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showAuxConfig && (
          <form onSubmit={handleSaveAuxConfig} className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3 pt-3 border-t border-slate-800 items-end">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">URL Servicio Auxiliar IA</label>
              <input
                type="text"
                value={voiceBaseUrl}
                onChange={(e) => setVoiceBaseUrl(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Token Voz (solo memoria)</label>
              <input
                type="password"
                value={voiceToken}
                onChange={(e) => setVoiceToken(e.target.value)}
                autoComplete="off"
                className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold cursor-pointer"
              >
                Aplicar configuración IA
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
};
