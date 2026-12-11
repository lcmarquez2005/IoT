/**
 * Motor puro de interpretación de orientación (giroscopio / DeviceOrientationEvent).
 */
import { DEFAULT_SENSOR_CONFIG } from './config';

export interface OrientationSample {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  absolute?: boolean;
  timestampMs?: number;
}

export interface OrientationCalibration {
  alpha: number;
  hasAlpha: boolean;
  beta: number;
  gamma: number;
  screenAngle: number;
  capturedAtMs: number;
}

export function normalizeCircularAngle(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let wrapped = ((deg % 360) + 360) % 360;
  if (wrapped > 180) wrapped -= 360;
  return wrapped;
}

export function compensateScreenOrientation(beta: number, gamma: number, screenAngle = 0) {
  const angle = ((Number(screenAngle) % 360) + 360) % 360;
  if (angle === 90) return { beta: -gamma, gamma: beta };
  if (angle === 270) return { beta: gamma, gamma: -beta };
  if (angle === 180) return { beta: -beta, gamma: -gamma };
  return { beta, gamma };
}

export function isValidOrientationSample(sample: OrientationSample | null | undefined): sample is { alpha: number | null; beta: number; gamma: number; timestampMs?: number } {
  return Boolean(sample && Number.isFinite(sample.beta) && Number.isFinite(sample.gamma));
}

export function createCalibrationSnapshot(sample: OrientationSample, screenAngle = 0): OrientationCalibration {
  if (!isValidOrientationSample(sample)) {
    throw new Error('No se puede calibrar sin lecturas válidas de beta y gamma.');
  }
  const hasAlpha = Number.isFinite(sample.alpha);
  const comp = compensateScreenOrientation(sample.beta, sample.gamma, screenAngle);
  return {
    alpha: hasAlpha ? (((sample.alpha as number) % 360) + 360) % 360 : 0,
    hasAlpha,
    beta: comp.beta,
    gamma: comp.gamma,
    screenAngle,
    capturedAtMs: Number.isFinite(sample.timestampMs) ? (sample.timestampMs as number) : 0,
  };
}

export function smoothRelativeOrientation(
  prev: { dAlpha: number; dBeta: number; dGamma: number } | null,
  next: { dAlpha: number; dBeta: number; dGamma: number },
  alpha = 0.35,
) {
  if (!prev) return { ...next };
  const a = Math.min(1, Math.max(0.05, alpha));
  return {
    dAlpha: prev.dAlpha + a * (next.dAlpha - prev.dAlpha),
    dBeta: prev.dBeta + a * (next.dBeta - prev.dBeta),
    dGamma: prev.dGamma + a * (next.dGamma - prev.dGamma),
  };
}

export function computeRelativeOrientation(
  sample: { alpha: number | null; beta: number; gamma: number },
  calibration: OrientationCalibration | null,
  screenAngle = 0,
) {
  const comp = compensateScreenOrientation(sample.beta, sample.gamma, screenAngle);
  if (!calibration) {
    return { dAlpha: 0, dBeta: comp.beta, dGamma: comp.gamma };
  }
  const hasAlpha = calibration.hasAlpha !== false && Number.isFinite(sample.alpha);
  return {
    dAlpha: hasAlpha ? normalizeCircularAngle((sample.alpha as number) - calibration.alpha) : 0,
    dBeta: comp.beta - calibration.beta,
    dGamma: comp.gamma - calibration.gamma,
  };
}

export function evaluateOrientationGesture(
  sample: OrientationSample | null | undefined,
  calibration: OrientationCalibration | null,
  config: Partial<typeof DEFAULT_SENSOR_CONFIG> = DEFAULT_SENSOR_CONFIG,
  prevActiveCommand: string | null = null,
  screenAngle = 0,
) {
  if (!isValidOrientationSample(sample)) {
    return {
      status: 'INVALID',
      gesture: 'DATOS_INVALIDOS',
      commandName: 'DETENER',
      codigo: 9,
      isNeutral: false,
      hasConflict: false,
      relative: { dAlpha: 0, dBeta: 0, dGamma: 0 },
      reason: 'Lectura de orientación nula o inválida',
    };
  }

  if (!calibration) {
    return {
      status: 'UNCALIBRATED',
      gesture: 'SIN_CALIBRAR',
      commandName: 'DETENER',
      codigo: 9,
      isNeutral: false,
      hasConflict: false,
      relative: { dAlpha: 0, dBeta: 0, dGamma: 0 },
      reason: 'Calibre la posición neutral antes de operar',
    };
  }

  const rawRel = computeRelativeOrientation(sample, calibration, screenAngle);
  const dBeta = config.invertForwardSign ? -rawRel.dBeta : rawRel.dBeta;
  const dGamma = config.invertTurnSign ? -rawRel.dGamma : rawRel.dGamma;
  const dAlpha = config.invertCabinSign ? -rawRel.dAlpha : rawRel.dAlpha;

  const trackEnter = config.trackDeadZoneDeg ?? 10;
  const cabinEnter = config.cabinDeadZoneDeg ?? 15;
  const hyst = config.hysteresisDeg ?? 3;

  const trackExit = Math.max(2, trackEnter - hyst);
  const cabinExit = Math.max(3, cabinEnter - hyst);

  const betaThr = prevActiveCommand === 'AVANZAR' || prevActiveCommand === 'RETROCEDER' ? trackExit : trackEnter;
  const gammaThr =
    prevActiveCommand === 'GIRAR_IZQUIERDA' || prevActiveCommand === 'GIRAR_DERECHA' ? trackExit : trackEnter;
  const alphaThr =
    prevActiveCommand === 'ABRIR_PALA' || prevActiveCommand === 'CERRAR_PALA' ? cabinExit : cabinEnter;

  const candidates: Array<{
    gesture: string;
    commandName: string;
    codigo: number;
    magnitude: number;
    axis: string;
  }> = [];

  if (Math.abs(dBeta) >= betaThr) {
    const isForward = dBeta < 0;
    candidates.push({
      gesture: isForward ? 'INCLINACION_ADELANTE' : 'INCLINACION_ATRAS',
      commandName: isForward ? 'AVANZAR' : 'RETROCEDER',
      codigo: isForward ? 1 : 2,
      magnitude: Math.abs(dBeta) - betaThr,
      axis: 'BETA',
    });
  }

  if (Math.abs(dGamma) >= gammaThr) {
    const isRight = dGamma > 0;
    candidates.push({
      gesture: isRight ? 'INCLINACION_DERECHA' : 'INCLINACION_IZQUIERDA',
      commandName: isRight ? 'GIRAR_DERECHA' : 'GIRAR_IZQUIERDA',
      codigo: isRight ? 4 : 3,
      magnitude: Math.abs(dGamma) - gammaThr,
      axis: 'GAMMA',
    });
  }

  if (Math.abs(dAlpha) >= alphaThr) {
    const isClockwiseRight = dAlpha < 0;
    candidates.push({
      gesture: isClockwiseRight ? 'ROTACION_CABINA_DERECHA' : 'ROTACION_CABINA_IZQUIERDA',
      commandName: isClockwiseRight ? 'ABRIR_PALA' : 'CERRAR_PALA',
      codigo: isClockwiseRight ? 7 : 8,
      magnitude: Math.abs(dAlpha) - alphaThr,
      axis: 'ALPHA',
    });
  }

  if (candidates.length === 0) {
    return {
      status: 'NEUTRAL',
      gesture: 'NEUTRAL',
      commandName: 'DETENER',
      codigo: 9,
      isNeutral: true,
      hasConflict: false,
      relative: { dAlpha, dBeta, dGamma },
      reason: 'Dentro de zona muerta neutral',
    };
  }

  candidates.sort((a, b) => b.magnitude - a.magnitude);
  if (candidates.length >= 2 && candidates[0].magnitude - candidates[1].magnitude < 5) {
    return {
      status: 'CONFLICT',
      gesture: 'CONFLICTO_EJES',
      commandName: 'DETENER',
      codigo: 9,
      isNeutral: false,
      hasConflict: true,
      relative: { dAlpha, dBeta, dGamma },
      reason: `Conflicto simultáneo entre ${candidates[0].axis} y ${candidates[1].axis}`,
    };
  }

  const winner = candidates[0];
  return {
    status: 'ACTIVE',
    gesture: winner.gesture,
    commandName: winner.commandName,
    codigo: winner.codigo,
    isNeutral: false,
    hasConflict: false,
    relative: { dAlpha, dBeta, dGamma },
    reason: `Eje ${winner.axis} superó umbral`,
  };
}
