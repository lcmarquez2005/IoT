/**
 * Gestor de sensores inerciales del navegador (DeviceOrientationEvent & DeviceMotionEvent).
 */
import { isValidOrientationSample, OrientationSample } from './orientation-engine';

export interface SensorReadingPayload {
  orientationSample: OrientationSample | null;
  motionSample: any;
  screenAngle: number;
  timestampMs: number;
  isSimulated: boolean;
}

export class SensorManager {
  onReading: ((reading: SensorReadingPayload) => void) | null;
  onStatus: ((status: { active: boolean; simulatorActive: boolean; permissionState: string; label: string }) => void) | null;
  onLog: ((entry: { level: string; message: string; at: string }) => void) | null;

  active = false;
  simulatorActive = false;
  permissionState = 'UNKNOWN';
  lastOrientation: OrientationSample | null = null;
  lastMotion: any = null;

  private _boundOrientation: (ev: DeviceOrientationEvent) => void;
  private _boundMotion: (ev: DeviceMotionEvent) => void;

  constructor({
    onReading = null,
    onStatus = null,
    onLog = null,
  }: {
    onReading?: SensorManager['onReading'];
    onStatus?: SensorManager['onStatus'];
    onLog?: SensorManager['onLog'];
  } = {}) {
    this.onReading = onReading;
    this.onStatus = onStatus;
    this.onLog = onLog;
    this._boundOrientation = (ev) => this._handleOrientation(ev);
    this._boundMotion = (ev) => this._handleMotion(ev);
  }

  static checkCapabilities() {
    const hasWindow = typeof window !== 'undefined';
    return {
      isSecureContext: hasWindow ? Boolean(window.isSecureContext) : false,
      hasOrientationApi: hasWindow && 'DeviceOrientationEvent' in window,
      hasMotionApi: hasWindow && 'DeviceMotionEvent' in window,
      needsOrientationPermission:
        hasWindow &&
        typeof DeviceOrientationEvent !== 'undefined' &&
        typeof (DeviceOrientationEvent as any).requestPermission === 'function',
      needsMotionPermission:
        hasWindow &&
        typeof DeviceMotionEvent !== 'undefined' &&
        typeof (DeviceMotionEvent as any).requestPermission === 'function',
    };
  }

  getScreenAngle(): number {
    if (typeof window === 'undefined') return 0;
    if (window.screen?.orientation && Number.isFinite(window.screen.orientation.angle)) {
      return window.screen.orientation.angle;
    }
    if (typeof (window as any).orientation === 'number') {
      return (window as any).orientation;
    }
    return 0;
  }

  async enableSensors() {
    const caps = SensorManager.checkCapabilities();
    if (!caps.isSecureContext) {
      this.permissionState = 'INSECURE_CONTEXT';
      this._emitStatus('Requiere HTTPS para acceder a sensores');
      this._emitLog('ERROR', 'Contexto no seguro: use HTTPS o localhost.');
      return { ok: false, state: this.permissionState };
    }

    if (!caps.hasOrientationApi && !caps.hasMotionApi) {
      this.permissionState = 'UNAVAILABLE';
      this._emitStatus('Sensores no disponibles en este dispositivo');
      this._emitLog('WARN', 'DeviceOrientationEvent / DeviceMotionEvent no soportados.');
      return { ok: false, state: this.permissionState };
    }

    try {
      if (caps.needsOrientationPermission) {
        const res = await (DeviceOrientationEvent as any).requestPermission();
        if (res !== 'granted') {
          this.permissionState = 'DENIED';
          this._emitStatus('Permiso de orientación denegado');
          return { ok: false, state: this.permissionState };
        }
      }
      if (caps.needsMotionPermission) {
        const res = await (DeviceMotionEvent as any).requestPermission();
        if (res !== 'granted') {
          this.permissionState = 'DENIED';
          this._emitStatus('Permiso de movimiento denegado');
          return { ok: false, state: this.permissionState };
        }
      }
    } catch (err: any) {
      this.permissionState = 'DENIED';
      this._emitStatus('Error solicitando permisos de sensores');
      this._emitLog('ERROR', err?.message || 'Error al solicitar permisos de sensores.');
      return { ok: false, state: this.permissionState };
    }

    this.disableSensors();
    this.simulatorActive = false;
    this.permissionState = 'GRANTED';
    this.active = true;

    window.addEventListener('deviceorientation', this._boundOrientation, true);
    window.addEventListener('devicemotion', this._boundMotion, true);

    this._emitStatus('Sensores activos');
    this._emitLog('INFO', 'Listeners deviceorientation y devicemotion registrados.');
    return { ok: true, state: this.permissionState };
  }

  disableSensors() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', this._boundOrientation, true);
      window.removeEventListener('devicemotion', this._boundMotion, true);
    }
    this.active = false;
    this.lastOrientation = null;
    this.lastMotion = null;
    this._emitStatus('Sensores desactivados');
  }

  pushSimulatedReading({ alpha = 0, beta = 0, gamma = 0, accX = 0, accY = 0, accZ = 0 } = {}) {
    this.simulatorActive = true;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastOrientation = { alpha, beta, gamma, absolute: false, timestampMs: now };
    this.lastMotion = {
      acceleration: { x: accX, y: accY, z: accZ },
      accelerationIncludingGravity: { x: accX, y: accY, z: accZ + 9.81 },
      rotationRate: { alpha: 0, beta: 0, gamma: 0 },
      interval: 16,
      timestampMs: now,
    };
    this._emitReading();
  }

  private _handleOrientation(ev: DeviceOrientationEvent) {
    if (!this.active) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const sample: OrientationSample = {
      alpha: ev.alpha,
      beta: ev.beta,
      gamma: ev.gamma,
      absolute: Boolean(ev.absolute),
      timestampMs: now,
    };
    if (!isValidOrientationSample(sample)) {
      return;
    }
    this.lastOrientation = sample;
    this._emitReading();
  }

  private _handleMotion(ev: DeviceMotionEvent) {
    if (!this.active) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastMotion = {
      acceleration: ev.acceleration
        ? { x: ev.acceleration.x, y: ev.acceleration.y, z: ev.acceleration.z }
        : null,
      accelerationIncludingGravity: ev.accelerationIncludingGravity
        ? {
            x: ev.accelerationIncludingGravity.x,
            y: ev.accelerationIncludingGravity.y,
            z: ev.accelerationIncludingGravity.z,
          }
        : null,
      rotationRate: ev.rotationRate
        ? {
            alpha: ev.rotationRate.alpha,
            beta: ev.rotationRate.beta,
            gamma: ev.rotationRate.gamma,
          }
        : null,
      interval: ev.interval ?? 0,
      timestampMs: now,
    };
    this._emitReading();
  }

  private _emitReading() {
    if (typeof this.onReading === 'function') {
      this.onReading({
        orientationSample: this.lastOrientation,
        motionSample: this.lastMotion,
        screenAngle: this.getScreenAngle(),
        timestampMs:
          this.lastOrientation?.timestampMs ||
          this.lastMotion?.timestampMs ||
          (typeof performance !== 'undefined' ? performance.now() : Date.now()),
        isSimulated: this.simulatorActive,
      });
    }
  }

  private _emitStatus(label: string) {
    if (typeof this.onStatus === 'function') {
      this.onStatus({
        active: this.active,
        simulatorActive: this.simulatorActive,
        permissionState: this.permissionState,
        label,
      });
    }
  }

  private _emitLog(level: string, message: string) {
    if (typeof this.onLog === 'function') {
      this.onLog({ level, message, at: new Date().toISOString() });
    }
  }
}
