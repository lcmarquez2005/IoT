/**
 * Motor puro de geometría e interpretación de gestos (Práctica 5.1 / 5.4).
 */
import { DEFAULT_CV_CONFIG } from './config';

export const HAND_LANDMARKS = Object.freeze({
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
});

export interface CvCalibration {
  calibrated: boolean;
  handednessFlipped: boolean;
  leftNeutralVector: { ux: number; uy: number; uz: number };
  rightNeutralVector: { ux: number; uy: number; uz: number };
  baselinePalmLength: number | null;
}

export const DEFAULT_CALIBRATION: CvCalibration = {
  calibrated: false,
  handednessFlipped: false,
  leftNeutralVector: { ux: 0, uy: -1, uz: 0 },
  rightNeutralVector: { ux: 0, uy: -1, uz: 0 },
  baselinePalmLength: null,
};

interface Point3D {
  x?: number;
  y?: number;
  z?: number;
}

export function distance2D(a: Point3D, b: Point3D): number {
  const dx = (a.x ?? 0) - (b.x ?? 0);
  const dy = (a.y ?? 0) - (b.y ?? 0);
  return Math.hypot(dx, dy);
}

export function jointAngleDeg(a: Point3D, b: Point3D, c: Point3D): number {
  const bax = (a.x ?? 0) - (b.x ?? 0);
  const bay = (a.y ?? 0) - (b.y ?? 0);
  const baz = (a.z ?? 0) - (b.z ?? 0);
  const bcx = (c.x ?? 0) - (b.x ?? 0);
  const bcy = (c.y ?? 0) - (b.y ?? 0);
  const bcz = (c.z ?? 0) - (b.z ?? 0);

  const magBA = Math.hypot(bax, bay, baz);
  const magBC = Math.hypot(bcx, bcy, bcz);
  if (magBA < 1e-6 || magBC < 1e-6) return 0;

  const dot = bax * bcx + bay * bcy + baz * bcz;
  const cosTheta = Math.max(-1, Math.min(1, dot / (magBA * magBC)));
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

export function resolveHandedness(
  rawHandedness: string,
  config: Partial<typeof DEFAULT_CV_CONFIG> = DEFAULT_CV_CONFIG,
  calibration: Partial<CvCalibration> = DEFAULT_CALIBRATION,
): 'Left' | 'Right' | 'Unknown' {
  if (rawHandedness !== 'Left' && rawHandedness !== 'Right') {
    return 'Unknown';
  }
  const invertByInput = Boolean(config.swapHandednessWhenUnmirroredInput);
  const invertByCal = Boolean(calibration?.handednessFlipped);
  const shouldInvert = invertByInput !== invertByCal;
  if (!shouldInvert) return rawHandedness;
  return rawHandedness === 'Left' ? 'Right' : 'Left';
}

export function computePalmMetrics(landmarks: Point3D[], config: Partial<typeof DEFAULT_CV_CONFIG> = DEFAULT_CV_CONFIG) {
  const wrist = landmarks[HAND_LANDMARKS.WRIST];
  const middleMcp = landmarks[HAND_LANDMARKS.MIDDLE_MCP];
  const thumbTip = landmarks[HAND_LANDMARKS.THUMB_TIP];
  const indexTip = landmarks[HAND_LANDMARKS.INDEX_TIP];

  const palmLength = distance2D(wrist, middleMcp);
  const safePalm = Math.max(palmLength, 1e-6);

  const xSign = config.mirrorDisplay ? -1 : 1;
  const vx = ((middleMcp.x ?? 0) - (wrist.x ?? 0)) * xSign;
  const vy = (middleMcp.y ?? 0) - (wrist.y ?? 0);
  const vz = (middleMcp.z ?? 0) - (wrist.z ?? 0);
  const mag3D = Math.hypot(vx, vy, vz) || 1;

  const pinchDist = distance2D(thumbTip, indexTip);
  const pinchRatio = pinchDist / safePalm;

  return {
    palmLength,
    validScale: palmLength >= (config.minPalmLength ?? DEFAULT_CV_CONFIG.minPalmLength),
    vector09: {
      ux: vx / mag3D,
      uy: vy / mag3D,
      uz: vz / mag3D,
    },
    pinchDist,
    pinchRatio,
  };
}

export function computeFingerStates(
  landmarks: Point3D[],
  palmLength: number,
  config: Partial<typeof DEFAULT_CV_CONFIG> = DEFAULT_CV_CONFIG,
) {
  const wrist = landmarks[HAND_LANDMARKS.WRIST];
  const safePalm = Math.max(palmLength, 1e-6);
  const extDeg = config.extendedAngleDeg ?? DEFAULT_CV_CONFIG.extendedAngleDeg;
  const curlDeg = config.curledAngleDeg ?? DEFAULT_CV_CONFIG.curledAngleDeg;

  const evalFinger = (mcpIdx: number, pipIdx: number, dipIdx: number, tipIdx: number) => {
    const pipAngle = jointAngleDeg(landmarks[mcpIdx], landmarks[pipIdx], landmarks[dipIdx]);
    const dipAngle = jointAngleDeg(landmarks[pipIdx], landmarks[dipIdx], landmarks[tipIdx]);
    const minAngle = Math.min(pipAngle, dipAngle);
    const tipDist = distance2D(landmarks[tipIdx], wrist) / safePalm;
    const pipDist = distance2D(landmarks[pipIdx], wrist) / safePalm;
    const mcpDist = distance2D(landmarks[mcpIdx], wrist) / safePalm;

    const extended = minAngle >= extDeg && tipDist > pipDist * 1.04;
    const curled = minAngle <= curlDeg || tipDist < mcpDist * 1.15;
    return { extended, curled, pipAngle, dipAngle, tipDist };
  };

  const thumbMcpAngle = jointAngleDeg(
    landmarks[HAND_LANDMARKS.THUMB_CMC],
    landmarks[HAND_LANDMARKS.THUMB_MCP],
    landmarks[HAND_LANDMARKS.THUMB_IP],
  );
  const thumbIpAngle = jointAngleDeg(
    landmarks[HAND_LANDMARKS.THUMB_MCP],
    landmarks[HAND_LANDMARKS.THUMB_IP],
    landmarks[HAND_LANDMARKS.THUMB_TIP],
  );
  const thumbToPinkyMcp =
    distance2D(landmarks[HAND_LANDMARKS.THUMB_TIP], landmarks[HAND_LANDMARKS.PINKY_MCP]) / safePalm;
  const thumbToIndexMcp =
    distance2D(landmarks[HAND_LANDMARKS.THUMB_TIP], landmarks[HAND_LANDMARKS.INDEX_MCP]) / safePalm;

  const thumbExtended = thumbIpAngle >= 135 && thumbMcpAngle >= 130 && thumbToPinkyMcp > 0.72 && thumbToIndexMcp > 0.45;
  const thumbCurled = !thumbExtended && (thumbToPinkyMcp < 0.65 || thumbIpAngle < 125);

  return {
    thumb: { extended: thumbExtended, curled: thumbCurled, mcpAngle: thumbMcpAngle, ipAngle: thumbIpAngle },
    index: evalFinger(5, 6, 7, 8),
    middle: evalFinger(9, 10, 11, 12),
    ring: evalFinger(13, 14, 15, 16),
    pinky: evalFinger(17, 18, 19, 20),
  };
}

export function createCalibrationFromHands(
  rawHands: Array<{ landmarks: Point3D[]; rawHandedness: string }> = [],
  config: Partial<typeof DEFAULT_CV_CONFIG> = DEFAULT_CV_CONFIG,
  prevCalibration: CvCalibration = DEFAULT_CALIBRATION,
): CvCalibration {
  const next: CvCalibration = {
    calibrated: false,
    handednessFlipped: Boolean(prevCalibration?.handednessFlipped),
    leftNeutralVector: { ...DEFAULT_CALIBRATION.leftNeutralVector },
    rightNeutralVector: { ...DEFAULT_CALIBRATION.rightNeutralVector },
    baselinePalmLength: prevCalibration?.baselinePalmLength ?? null,
  };

  for (const h of rawHands) {
    if (!h?.landmarks || h.landmarks.length < 21) continue;
    const side = resolveHandedness(h.rawHandedness, config, next);
    const metrics = computePalmMetrics(h.landmarks, config);
    if (!metrics.validScale) continue;
    if (side === 'Left') {
      next.leftNeutralVector = { ...metrics.vector09 };
      next.baselinePalmLength = metrics.palmLength;
      next.calibrated = true;
    } else if (side === 'Right') {
      next.rightNeutralVector = { ...metrics.vector09 };
      next.baselinePalmLength = next.baselinePalmLength ?? metrics.palmLength;
      next.calibrated = true;
    }
  }
  return next;
}

function classifyLeftHand(
  metrics: ReturnType<typeof computePalmMetrics>,
  fingers: ReturnType<typeof computeFingerStates>,
  config: Partial<typeof DEFAULT_CV_CONFIG>,
  previousSymbol: string | null = null,
) {
  const t = fingers.thumb.extended;
  const i = fingers.index.extended;
  const m = fingers.middle.extended;
  const r = fingers.ring.extended;
  const p = fingers.pinky.extended;

  const fourCurled = fingers.index.curled && fingers.middle.curled && fingers.ring.curled && fingers.pinky.curled;

  if (fourCurled && !t) {
    return { symbol: 'FIST_LEFT', commandName: null, codigo: null, isFist: true, isAmbiguous: false, heuristicScore: 0.92 };
  }

  const hystPinch =
    previousSymbol === 'CERRAR_PALA'
      ? (config.pinchExitRatio ?? DEFAULT_CV_CONFIG.pinchExitRatio)
      : (config.pinchEnterRatio ?? DEFAULT_CV_CONFIG.pinchEnterRatio);

  if (metrics.pinchRatio <= hystPinch && !(m && r && p)) {
    const score = Math.min(1, Math.max(0.65, 1 - metrics.pinchRatio));
    return { symbol: 'CERRAR_PALA', commandName: 'CERRAR_PALA', codigo: 8, isFist: false, isAmbiguous: false, heuristicScore: score, pinchActive: true };
  }

  if (t && i && m && r && p) {
    return { symbol: 'NEUTRAL_LEFT', commandName: null, codigo: null, isFist: false, isAmbiguous: false, heuristicScore: 0.9 };
  }

  if (fingers.thumb.curled && i && m && r && p) {
    return { symbol: 'RETROCEDER', commandName: 'RETROCEDER', codigo: 2, isFist: false, isAmbiguous: false, heuristicScore: 0.88 };
  }

  if (fingers.index.curled && m && r && p) {
    return { symbol: 'GIRAR_IZQUIERDA', commandName: 'GIRAR_IZQUIERDA', codigo: 3, isFist: false, isAmbiguous: false, heuristicScore: 0.88 };
  }

  if (i && m && r && fingers.pinky.curled) {
    return { symbol: 'BAJAR_BRAZO', commandName: 'BAJAR_BRAZO', codigo: 6, isFist: false, isAmbiguous: false, heuristicScore: 0.88 };
  }

  if (i && fingers.middle.curled && fingers.ring.curled && p) {
    return { symbol: 'CERRAR_PALA', commandName: 'CERRAR_PALA', codigo: 8, isFist: false, isAmbiguous: false, heuristicScore: 0.88 };
  }

  if (i && fingers.middle.curled && fingers.ring.curled && fingers.pinky.curled) {
    return { symbol: 'TOGGLE_MUSIC', commandName: 'TOGGLE_MUSIC', codigo: 11, isFist: false, isAmbiguous: false, heuristicScore: 0.87 };
  }

  if (t && fourCurled) {
    return { symbol: 'TOGGLE_LIGHT', commandName: 'TOGGLE_LIGHT', codigo: 12, isFist: false, isAmbiguous: false, heuristicScore: 0.87 };
  }

  return { symbol: 'AMBIGUOUS_LEFT', commandName: null, codigo: null, isFist: false, isAmbiguous: true, heuristicScore: 0.3 };
}

function classifyRightHand(
  metrics: ReturnType<typeof computePalmMetrics>,
  fingers: ReturnType<typeof computeFingerStates>,
  config: Partial<typeof DEFAULT_CV_CONFIG>,
  previousSymbol: string | null = null,
) {
  const t = fingers.thumb.extended;
  const i = fingers.index.extended;
  const m = fingers.middle.extended;
  const r = fingers.ring.extended;
  const p = fingers.pinky.extended;

  const fourCurled = fingers.index.curled && fingers.middle.curled && fingers.ring.curled && fingers.pinky.curled;

  if (fourCurled && !t) {
    return { symbol: 'FIST_RIGHT', commandName: null, codigo: null, isFist: true, isAmbiguous: false, heuristicScore: 0.92 };
  }

  const hystPinch =
    previousSymbol === 'ABRIR_PALA'
      ? (config.pinchExitRatio ?? DEFAULT_CV_CONFIG.pinchExitRatio)
      : (config.pinchEnterRatio ?? DEFAULT_CV_CONFIG.pinchEnterRatio);

  if (metrics.pinchRatio <= hystPinch && !(m && r && p)) {
    const score = Math.min(1, Math.max(0.65, 1 - metrics.pinchRatio));
    return { symbol: 'ABRIR_PALA', commandName: 'ABRIR_PALA', codigo: 7, isFist: false, isAmbiguous: false, heuristicScore: score, pinchActive: true };
  }

  if (t && i && m && r && p) {
    return { symbol: 'NEUTRAL_RIGHT', commandName: null, codigo: null, isFist: false, isAmbiguous: false, heuristicScore: 0.9 };
  }

  if (fingers.thumb.curled && i && m && r && p) {
    return { symbol: 'AVANZAR', commandName: 'AVANZAR', codigo: 1, isFist: false, isAmbiguous: false, heuristicScore: 0.88 };
  }

  if (fingers.index.curled && m && r && p) {
    return { symbol: 'GIRAR_DERECHA', commandName: 'GIRAR_DERECHA', codigo: 4, isFist: false, isAmbiguous: false, heuristicScore: 0.88 };
  }

  if (i && m && r && fingers.pinky.curled) {
    return { symbol: 'SUBIR_BRAZO', commandName: 'SUBIR_BRAZO', codigo: 5, isFist: false, isAmbiguous: false, heuristicScore: 0.88 };
  }

  if (i && fingers.middle.curled && fingers.ring.curled && p) {
    return { symbol: 'ABRIR_PALA', commandName: 'ABRIR_PALA', codigo: 7, isFist: false, isAmbiguous: false, heuristicScore: 0.88 };
  }

  if (i && fingers.middle.curled && fingers.ring.curled && fingers.pinky.curled) {
    return { symbol: 'ENCENDER', commandName: 'ENCENDER', codigo: 10, isFist: false, isAmbiguous: false, heuristicScore: 0.87 };
  }

  if (t && fourCurled) {
    return { symbol: 'TOGGLE_LIGHT', commandName: 'TOGGLE_LIGHT', codigo: 12, isFist: false, isAmbiguous: false, heuristicScore: 0.87 };
  }

  return { symbol: 'AMBIGUOUS_RIGHT', commandName: null, codigo: null, isFist: false, isAmbiguous: true, heuristicScore: 0.3 };
}

export function evaluateHandsFrame({
  rawHands = [],
  config = DEFAULT_CV_CONFIG,
  calibration = DEFAULT_CALIBRATION,
  previousState = {},
}: {
  rawHands?: Array<{ landmarks: Point3D[]; rawHandedness: string; handednessScore?: number }>;
  config?: Partial<typeof DEFAULT_CV_CONFIG>;
  calibration?: CvCalibration;
  previousState?: { leftSymbol?: string | null; rightSymbol?: string | null };
} = {}) {
  if (!Array.isArray(rawHands) || rawHands.length === 0) {
    return {
      status: 'NO_HANDS',
      symbol: 'NO_HANDS',
      commandName: null as string | null,
      codigo: null as number | null,
      priority: 'NORMAL',
      isAmbiguous: false,
      hasConflict: false,
      heuristicScore: 0,
      hands: [] as any[],
      leftResult: null as any,
      rightResult: null as any,
    };
  }

  const parsedHands: any[] = [];
  for (const h of rawHands) {
    if (!h?.landmarks || h.landmarks.length < 21) continue;
    const handedness = resolveHandedness(h.rawHandedness, config, calibration);
    const metrics = computePalmMetrics(h.landmarks, config);
    if (!metrics.validScale) {
      parsedHands.push({
        handedness,
        handednessScore: h.handednessScore ?? 0,
        landmarks: h.landmarks,
        symbol: 'TOO_SMALL',
        isFist: false,
        isAmbiguous: true,
        metrics: { ...metrics, pinchActive: false },
        fingers: null,
      });
      continue;
    }

    const fingers = computeFingerStates(h.landmarks, metrics.palmLength, config);
    if (handedness === 'Left') {
      const res = classifyLeftHand(metrics, fingers, config, previousState.leftSymbol);
      parsedHands.push({
        handedness,
        handednessScore: h.handednessScore ?? 0,
        landmarks: h.landmarks,
        ...res,
        metrics: { ...metrics, pinchActive: Boolean((res as any).pinchActive) },
        fingers,
      });
    } else if (handedness === 'Right') {
      const res = classifyRightHand(metrics, fingers, config, previousState.rightSymbol);
      parsedHands.push({
        handedness,
        handednessScore: h.handednessScore ?? 0,
        landmarks: h.landmarks,
        ...res,
        metrics: { ...metrics, pinchActive: Boolean((res as any).pinchActive) },
        fingers,
      });
    } else {
      parsedHands.push({
        handedness: 'Unknown',
        handednessScore: h.handednessScore ?? 0,
        landmarks: h.landmarks,
        symbol: 'UNKNOWN_SIDE',
        commandName: null,
        codigo: null,
        isFist: false,
        isAmbiguous: true,
        heuristicScore: 0,
        metrics: { ...metrics, pinchActive: false },
        fingers,
      });
    }
  }

  const leftHands = parsedHands.filter((h) => h.handedness === 'Left');
  const rightHands = parsedHands.filter((h) => h.handedness === 'Right');
  const unknownHands = parsedHands.filter((h) => h.handedness === 'Unknown');

  if (leftHands.length > 1 || rightHands.length > 1 || unknownHands.length > 0) {
    return {
      status: 'AMBIGUOUS',
      symbol: 'AMBIGUOUS_HANDEDNESS',
      commandName: null,
      codigo: null,
      priority: 'NORMAL',
      isAmbiguous: true,
      hasConflict: false,
      heuristicScore: 0.2,
      hands: parsedHands,
      leftResult: leftHands[0] || null,
      rightResult: rightHands[0] || null,
    };
  }

  const left = leftHands[0] || null;
  const right = rightHands[0] || null;

  if (left?.isFist && right?.isFist) {
    return {
      status: 'EMERGENCY_STOP',
      symbol: 'BOTH_FISTS_STOP',
      commandName: 'DETENER',
      codigo: 9,
      priority: 'EMERGENCY',
      isAmbiguous: false,
      hasConflict: false,
      heuristicScore: Math.min(left.heuristicScore ?? 0.9, right.heuristicScore ?? 0.9),
      hands: parsedHands,
      leftResult: left,
      rightResult: right,
    };
  }

  const leftActive = Boolean(left && left.codigo !== null && left.codigo !== undefined);
  const rightActive = Boolean(right && right.codigo !== null && right.codigo !== undefined);

  if (leftActive && rightActive) {
    return {
      status: 'CONFLICT',
      symbol: 'CONFLICT_STOP',
      commandName: 'DETENER',
      codigo: 9,
      priority: 'CONFLICT',
      isAmbiguous: false,
      hasConflict: true,
      heuristicScore: 1,
      hands: parsedHands,
      leftResult: left,
      rightResult: right,
    };
  }

  if (leftActive) {
    return {
      status: 'CANDIDATE',
      symbol: left.symbol,
      commandName: left.commandName,
      codigo: left.codigo,
      priority: 'NORMAL',
      isAmbiguous: false,
      hasConflict: false,
      heuristicScore: left.heuristicScore,
      hands: parsedHands,
      leftResult: left,
      rightResult: right,
    };
  }

  if (rightActive) {
    return {
      status: 'CANDIDATE',
      symbol: right.symbol,
      commandName: right.commandName,
      codigo: right.codigo,
      priority: 'NORMAL',
      isAmbiguous: false,
      hasConflict: false,
      heuristicScore: right.heuristicScore,
      hands: parsedHands,
      leftResult: left,
      rightResult: right,
    };
  }

  const anyAmbiguous = Boolean(left?.isAmbiguous || right?.isAmbiguous);
  return {
    status: anyAmbiguous ? 'AMBIGUOUS' : 'NEUTRAL',
    symbol: anyAmbiguous ? left?.symbol || right?.symbol || 'AMBIGUOUS' : left?.symbol || right?.symbol || 'NEUTRAL',
    commandName: null,
    codigo: null,
    priority: 'NORMAL',
    isAmbiguous: anyAmbiguous,
    hasConflict: false,
    heuristicScore: Math.max(left?.heuristicScore ?? 0, right?.heuristicScore ?? 0),
    hands: parsedHands,
    leftResult: left,
    rightResult: right,
  };
}
