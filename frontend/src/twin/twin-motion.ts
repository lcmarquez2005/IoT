/**
 * Motor cinemático puro del Gemelo Digital 3D (sin dependencias de Three.js ni DOM).
 */
import { MOVEMENT_SPEC_TABLE, TWIN_DEFAULT_CONFIG } from './config';

export const NODE_NAMES = Object.freeze({
  ROOT: 'excavator_root',
  CHASSIS: 'chassis',
  TRACK_LEFT: 'track_left',
  TRACK_RIGHT: 'track_right',
  TURRET_PIVOT: 'turret_pivot',
  CAB: 'cab',
  BOOM_PIVOT: 'boom_pivot',
  STICK_PIVOT: 'stick_pivot',
  BUCKET_PIVOT: 'bucket_pivot',
  PISTON_LIFT: 'piston_lift',
  PISTON_STICK: 'piston_stick',
  PISTON_BUCKET: 'piston_bucket',
});

export const EXCAVATOR_SPECS = Object.freeze({
  scaleLabel: '1:64',
  envelope: {
    lengthM: 0.170,
    widthM: 0.045,
    heightM: 0.080,
  },
  track: {
    lengthM: 0.068,
    widthM: 0.011,
    heightM: 0.018,
    separationM: 0.034,
  },
  turret: {
    lengthM: 0.072,
    widthM: 0.042,
    heightM: 0.028,
    pivotZOffsetM: -0.007,
    pivotYOffsetM: 0.018,
  },
  cab: {
    lengthM: 0.032,
    widthM: 0.020,
    heightM: 0.028,
    frontTrackProtrusionM: 0.011,
  },
  boom: {
    pinLengthM: 0.074,
    pivotLocal: { x: -0.006, y: 0.013, z: 0.026 },
  },
  stick: {
    pinLengthM: 0.044,
    pivotLocal: { x: 0, y: 0, z: 0.074 },
  },
  bucket: {
    lengthM: 0.026,
    widthM: 0.022,
    heightM: 0.020,
    teethCount: 5,
    pivotLocal: { x: 0, y: 0, z: 0.044 },
  },
  colors: {
    ochre: '#c87d28',
    cabWhite: '#e8eaed',
    graphite: '#2c3036',
    trackFrame: '#4b5563',
    trackBand: '#1f2328',
    chassisBridge: '#374151',
    windowFrame: '#181b20',
    pinSilver: '#d1d5db',
    bucketSteel: '#6b7280',
    pistonRod: '#9ca3af',
    ledGreen: '#b5e61d',
  },
});

export const KINEMATIC_LIMITS = Object.freeze({
  turretY: { min: -(150 * Math.PI) / 180, max: (150 * Math.PI) / 180, initial: 0, wrap: false },
  boomX: { min: -1.05, max: 0.22, initial: -0.68 },
  stickX: { min: 0.45, max: 2.05, initial: 1.28 },
  bucketX: { min: -0.35, max: 1.55, initial: 0.55 },
  floorMinYM: 0.002,
});

export interface ExcavatorPose {
  x: number;
  z: number;
  heading: number;
  trackLeftOffset: number;
  trackRightOffset: number;
  turretY: number;
  boomX: number;
  stickX: number;
  bucketX: number;
  powerOn: boolean;
  musicOn: boolean;
  lightOn: boolean;
}

export interface MotionState {
  codigo: number;
  nombre: string;
  source: string;
  active: boolean;
  activeUntilMs: number;
  vL: number;
  vR: number;
  turretVel: number;
  boomVel: number;
  stickVel: number;
  bucketVel: number;
  armCyclePhase: 'up' | 'down' | 'curl_bottom' | null;
}

export interface PoseSnapshot extends ExcavatorPose {
  motion: MotionState;
  kinematics: ReturnType<typeof computeArmPlanarKinematics>;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function normalizeAngleRad(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let a = (rad + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

export function computeArmPlanarKinematics({
  boomX = KINEMATIC_LIMITS.boomX.initial,
  stickX = KINEMATIC_LIMITS.stickX.initial,
  bucketX = KINEMATIC_LIMITS.bucketX.initial,
} = {}) {
  const boomBaseY = EXCAVATOR_SPECS.turret.pivotYOffsetM + EXCAVATOR_SPECS.boom.pivotLocal.y;
  const boomBaseZ = EXCAVATOR_SPECS.turret.pivotZOffsetM + EXCAVATOR_SPECS.boom.pivotLocal.z;

  const boomPitch = boomX;
  const stickPinZ = boomBaseZ + EXCAVATOR_SPECS.boom.pinLengthM * Math.cos(boomPitch);
  const stickPinY = boomBaseY - EXCAVATOR_SPECS.boom.pinLengthM * Math.sin(boomPitch);

  const stickPitch = boomPitch + stickX;
  const bucketPinZ = stickPinZ + EXCAVATOR_SPECS.stick.pinLengthM * Math.cos(stickPitch);
  const bucketPinY = stickPinY - EXCAVATOR_SPECS.stick.pinLengthM * Math.sin(stickPitch);

  const bucketPitch = stickPitch + bucketX;
  const bucketRadius = 0.022;
  const bucketTipZ = bucketPinZ + bucketRadius * Math.cos(bucketPitch - 0.55);
  const bucketTipY = bucketPinY - bucketRadius * Math.sin(bucketPitch - 0.15);

  const minBucketY = Math.min(bucketPinY, bucketTipY, bucketPinY - 0.016);
  const maxArmY = Math.max(boomBaseY, stickPinY + 0.003, bucketPinY);

  return {
    boomBase: { y: boomBaseY, z: boomBaseZ },
    stickPin: { y: stickPinY, z: stickPinZ },
    bucketPin: { y: bucketPinY, z: bucketPinZ },
    bucketTip: { y: bucketTipY, z: bucketTipZ },
    minBucketY,
    maxArmY,
  };
}

export class TwinMotionController {
  config: typeof TWIN_DEFAULT_CONFIG;
  pose: ExcavatorPose;
  motion: MotionState;

  constructor(config = TWIN_DEFAULT_CONFIG) {
    this.config = { ...TWIN_DEFAULT_CONFIG, ...config };
    this.pose = this.createInitialPose();
    this.motion = this._createIdleMotion();
  }

  createInitialPose(): ExcavatorPose {
    return {
      x: 0,
      z: 0,
      heading: 0,
      trackLeftOffset: 0,
      trackRightOffset: 0,
      turretY: KINEMATIC_LIMITS.turretY.initial,
      boomX: KINEMATIC_LIMITS.boomX.initial,
      stickX: KINEMATIC_LIMITS.stickX.initial,
      bucketX: KINEMATIC_LIMITS.bucketX.initial,
      powerOn: false,
      musicOn: false,
      lightOn: false,
    };
  }

  private _createIdleMotion(): MotionState {
    return {
      codigo: 9,
      nombre: 'DETENER',
      source: 'INIT',
      active: false,
      activeUntilMs: 0,
      vL: 0,
      vR: 0,
      turretVel: 0,
      boomVel: 0,
      stickVel: 0,
      bucketVel: 0,
      armCyclePhase: null,
    };
  }

  getPoseSnapshot(): PoseSnapshot {
    return {
      ...this.pose,
      motion: { ...this.motion },
      kinematics: computeArmPlanarKinematics(this.pose),
    };
  }

  resetVisualPose(): PoseSnapshot {
    const prevAux = {
      powerOn: this.pose.powerOn,
      musicOn: this.pose.musicOn,
      lightOn: this.pose.lightOn,
    };
    this.pose = { ...this.createInitialPose(), ...prevAux };
    this.motion = this._createIdleMotion();
    return this.getPoseSnapshot();
  }

  applyCommand({
    codigo,
    nombre = '',
    durationMs = null,
    continuous = false,
    source = 'SIM',
    nowMs = 0,
  }: {
    codigo: number;
    nombre?: string;
    durationMs?: number | null;
    continuous?: boolean;
    source?: string;
    nowMs?: number;
  }) {
    const code = Number(codigo);
    const spec = MOVEMENT_SPEC_TABLE[code];
    if (!spec) {
      return { ok: false as const, reason: `Código ${codigo} fuera de catálogo` };
    }

    if (code === 9) {
      this.motion = { ...this._createIdleMotion(), source };
      return { ok: true as const, stopped: true, codigo: 9, nombre: 'DETENER' };
    }

    if (code === 10) {
      this.pose.powerOn = !this.pose.powerOn;
      if (this.pose.powerOn) {
        this.pose.lightOn = true;
        this.pose.musicOn = true;
      } else {
        this.pose.lightOn = false;
        this.pose.musicOn = false;
        this.motion = { ...this._createIdleMotion(), source };
      }
      return { ok: true as const, toggled: 'powerOn', value: this.pose.powerOn, codigo: 10, nombre: 'ENCENDER' };
    }

    if (code === 11) {
      this.pose.musicOn = !this.pose.musicOn;
      return { ok: true as const, toggled: 'musicOn', value: this.pose.musicOn, codigo: 11, nombre: 'TOGGLE_MUSIC' };
    }

    if (code === 12) {
      this.pose.lightOn = !this.pose.lightOn;
      return { ok: true as const, toggled: 'lightOn', value: this.pose.lightOn, codigo: 12, nombre: 'TOGGLE_LIGHT' };
    }

    const hasExplicitDuration = durationMs !== null && Number.isFinite(durationMs) && durationMs > 0;
    const isContinuousHold = Boolean(continuous) && !hasExplicitDuration;
    const rawDur = hasExplicitDuration
      ? (durationMs as number)
      : spec.defaultDurationMs || this.config.commandDefaultDurationMs;
    const boundedDurationMs = isContinuousHold ? Infinity : clamp(rawDur, 100, this.config.commandMaxDurationMs);

    const next: MotionState = {
      ...this._createIdleMotion(),
      codigo: code,
      nombre: nombre || spec.nombre,
      source,
      active: true,
      activeUntilMs: isContinuousHold ? Infinity : nowMs + boundedDurationMs,
    };

    switch (code) {
      case 1:
        next.vL = this.config.linearSpeedMps;
        next.vR = this.config.linearSpeedMps;
        break;
      case 2:
        next.vL = -this.config.linearSpeedMps;
        next.vR = -this.config.linearSpeedMps;
        break;
      case 3:
        next.vL = -this.config.turnTrackSpeedMps;
        next.vR = this.config.turnTrackSpeedMps;
        break;
      case 4:
        next.vL = this.config.turnTrackSpeedMps;
        next.vR = -this.config.turnTrackSpeedMps;
        break;
      case 5:
        next.armCyclePhase = 'up';
        next.boomVel = -this.config.boomSpeedRadPs;
        next.stickVel = -this.config.stickSpeedRadPs;
        next.bucketVel = -this.config.bucketSpeedRadPs * 1.15;
        break;
      case 6:
        next.armCyclePhase = 'down';
        next.boomVel = this.config.boomSpeedRadPs;
        next.stickVel = this.config.stickSpeedRadPs;
        next.bucketVel = this.config.bucketSpeedRadPs * 1.15;
        break;
      case 7:
        next.turretVel = -this.config.turretSpeedRadPs;
        next.bucketVel = -this.config.bucketSpeedRadPs * 0.5;
        break;
      case 8:
        next.turretVel = this.config.turretSpeedRadPs;
        next.bucketVel = this.config.bucketSpeedRadPs * 0.5;
        break;
      default:
        break;
    }

    this.motion = next;
    return {
      ok: true as const,
      codigo: code,
      nombre: next.nombre,
      boundedDurationMs,
    };
  }

  step(rawDtSeconds: number, nowMs = 0): PoseSnapshot {
    if (!Number.isFinite(rawDtSeconds) || rawDtSeconds <= 0) {
      return this.getPoseSnapshot();
    }

    const dt = clamp(rawDtSeconds, 0, this.config.maxDeltaS);

    if (this.motion.active && nowMs >= this.motion.activeUntilMs) {
      this.motion = { ...this._createIdleMotion(), source: 'TIMEOUT_LOCAL' };
      return this.getPoseSnapshot();
    }

    if (!this.motion.active) {
      return this.getPoseSnapshot();
    }

    const { vL, vR, turretVel, boomVel, stickVel, bucketVel } = this.motion;

    if (vL !== 0 || vR !== 0) {
      const L = this.config.trackSeparationM;
      const v = (vR + vL) / 2;
      const omega = (vR - vL) / L;

      this.pose.heading = normalizeAngleRad(this.pose.heading + omega * dt);
      this.pose.x += v * Math.sin(this.pose.heading) * dt;
      this.pose.z += v * Math.cos(this.pose.heading) * dt;

      this.pose.trackLeftOffset += vL * dt;
      this.pose.trackRightOffset += vR * dt;
    }

    if (turretVel !== 0) {
      this.pose.turretY = clamp(
        this.pose.turretY + turretVel * dt,
        KINEMATIC_LIMITS.turretY.min,
        KINEMATIC_LIMITS.turretY.max,
      );
    }

    if (this.motion.armCyclePhase || boomVel !== 0 || stickVel !== 0 || bucketVel !== 0) {
      if (this.motion.armCyclePhase) {
        let targetBoomVel = 0;
        let targetStickVel = 0;
        let targetBucketVel = 0;

        if (this.motion.armCyclePhase === 'up') {
          targetBoomVel = -this.config.boomSpeedRadPs;
          targetStickVel = -this.config.stickSpeedRadPs;
          targetBucketVel = -this.config.bucketSpeedRadPs * 1.15;
        } else if (this.motion.armCyclePhase === 'down') {
          targetBoomVel = this.config.boomSpeedRadPs;
          targetStickVel = this.config.stickSpeedRadPs * 1.0;
          targetBucketVel = this.config.bucketSpeedRadPs * 1.15;
        } else if (this.motion.armCyclePhase === 'curl_bottom') {
          targetBoomVel = 0;
          targetStickVel = this.config.stickSpeedRadPs * 1.25;
          targetBucketVel = this.config.bucketSpeedRadPs * 1.45;
        }

        const blend = 1 - Math.exp(-12 * dt);
        this.motion.boomVel += (targetBoomVel - this.motion.boomVel) * blend;
        this.motion.stickVel += (targetStickVel - this.motion.stickVel) * blend;
        this.motion.bucketVel += (targetBucketVel - this.motion.bucketVel) * blend;
      }

      const curBoomVel = this.motion.boomVel;
      const curStickVel = this.motion.stickVel;
      const curBucketVel = this.motion.bucketVel;

      const nextBoom = clamp(
        this.pose.boomX + curBoomVel * dt,
        KINEMATIC_LIMITS.boomX.min,
        KINEMATIC_LIMITS.boomX.max,
      );
      const nextStick = clamp(
        this.pose.stickX + curStickVel * dt,
        KINEMATIC_LIMITS.stickX.min,
        KINEMATIC_LIMITS.stickX.max,
      );
      const nextBucket = clamp(
        this.pose.bucketX + curBucketVel * dt,
        KINEMATIC_LIMITS.bucketX.min,
        KINEMATIC_LIMITS.bucketX.max,
      );

      const candidateFk = computeArmPlanarKinematics({
        boomX: nextBoom,
        stickX: nextStick,
        bucketX: nextBucket,
      });

      const currentFk = computeArmPlanarKinematics(this.pose);
      const hitsFloor = candidateFk.minBucketY < KINEMATIC_LIMITS.floorMinYM;
      const movingHigher = candidateFk.minBucketY >= currentFk.minBucketY;

      if (this.motion.armCyclePhase === 'curl_bottom') {
        this.pose.stickX = nextStick;
        this.pose.bucketX = nextBucket;
        let guard = 0;
        while (computeArmPlanarKinematics(this.pose).minBucketY < KINEMATIC_LIMITS.floorMinYM && guard < 10) {
          this.pose.boomX = clamp(
            this.pose.boomX - 0.01,
            KINEMATIC_LIMITS.boomX.min,
            KINEMATIC_LIMITS.boomX.max,
          );
          guard += 1;
        }
      } else if (!hitsFloor || (curBoomVel < 0 && movingHigher)) {
        this.pose.boomX = nextBoom;
        this.pose.stickX = nextStick;
        this.pose.bucketX = nextBucket;
      } else {
        const bucketOnlyFk = computeArmPlanarKinematics({
          boomX: this.pose.boomX,
          stickX: this.pose.stickX,
          bucketX: nextBucket,
        });
        if (bucketOnlyFk.minBucketY >= KINEMATIC_LIMITS.floorMinYM || bucketOnlyFk.minBucketY >= currentFk.minBucketY) {
          this.pose.bucketX = nextBucket;
        }
      }

      const eps = 0.015;
      if (this.motion.armCyclePhase === 'up') {
        const atTop =
          this.pose.boomX <= KINEMATIC_LIMITS.boomX.min + eps &&
          this.pose.stickX <= KINEMATIC_LIMITS.stickX.min + eps &&
          this.pose.bucketX <= KINEMATIC_LIMITS.bucketX.min + eps;
        if (atTop) {
          this.motion.armCyclePhase = 'down';
        }
      } else if (this.motion.armCyclePhase === 'down') {
        const atBottomLimit = this.pose.boomX >= KINEMATIC_LIMITS.boomX.max - eps;
        if (hitsFloor || atBottomLimit) {
          this.motion.armCyclePhase = 'curl_bottom';
          this.motion.boomVel = 0;
        }
      } else if (this.motion.armCyclePhase === 'curl_bottom') {
        const fullyCurled =
          this.pose.stickX >= KINEMATIC_LIMITS.stickX.max - eps &&
          this.pose.bucketX >= KINEMATIC_LIMITS.bucketX.max - eps;
        if (fullyCurled) {
          this.motion.armCyclePhase = 'up';
        }
      }
    }

    return this.getPoseSnapshot();
  }
}
