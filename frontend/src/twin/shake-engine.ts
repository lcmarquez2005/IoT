/**
 * Motor puro de detección de sacudida vertical (acelerómetro / DeviceMotionEvent).
 */
import { DEFAULT_SENSOR_CONFIG } from './config';

const DEG_TO_RAD = Math.PI / 180;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function isValidVector3(vec: any): vec is Vec3 {
  return Boolean(vec && Number.isFinite(vec.x) && Number.isFinite(vec.y) && Number.isFinite(vec.z));
}

export function projectLinearAccelerationToWorldZ(
  linearAcc: Vec3,
  orientation: { beta?: number | null; gamma?: number | null } | null | undefined,
): number | null {
  if (!isValidVector3(linearAcc) || !orientation) return null;
  if (!Number.isFinite(orientation.beta) || !Number.isFinite(orientation.gamma)) return null;

  const betaRad = (orientation.beta as number) * DEG_TO_RAD;
  const gammaRad = (orientation.gamma as number) * DEG_TO_RAD;

  const sinB = Math.sin(betaRad);
  const cosB = Math.cos(betaRad);
  const sinG = Math.sin(gammaRad);
  const cosG = Math.cos(gammaRad);

  return -cosB * sinG * linearAcc.x + sinB * linearAcc.y + cosB * cosG * linearAcc.z;
}

export function createShakeDetector(initialConfig: Partial<typeof DEFAULT_SENSOR_CONFIG> = DEFAULT_SENSOR_CONFIG) {
  let config = { ...DEFAULT_SENSOR_CONFIG, ...initialConfig };
  let gravityEstimate: Vec3 | null = null;
  let gravitySamples = 0;

  let phase: 'IDLE' | 'IMPULSE' | 'LOCKOUT' = 'IDLE';
  let impulseDir = 0;
  let impulseAtMs = 0;
  let lockoutUntilMs = 0;

  function reset() {
    gravityEstimate = null;
    gravitySamples = 0;
    phase = 'IDLE';
    impulseDir = 0;
    impulseAtMs = 0;
    lockoutUntilMs = 0;
  }

  function updateConfig(nextConfig: Partial<typeof DEFAULT_SENSOR_CONFIG>) {
    config = { ...config, ...nextConfig };
  }

  function resolveLinearAcceleration(motionSample: any) {
    if (!motionSample) {
      return { linear: null as Vec3 | null, source: 'NONE', reliable: false };
    }

    if (isValidVector3(motionSample.acceleration)) {
      return { linear: motionSample.acceleration, source: 'HARDWARE_LINEAR', reliable: true };
    }

    if (isValidVector3(motionSample.accelerationIncludingGravity)) {
      const raw = motionSample.accelerationIncludingGravity;
      const alpha = config.gravityLowPassAlpha ?? 0.8;
      if (!gravityEstimate) {
        gravityEstimate = { x: raw.x, y: raw.y, z: raw.z };
        gravitySamples = 1;
      } else {
        gravityEstimate = {
          x: alpha * gravityEstimate.x + (1 - alpha) * raw.x,
          y: alpha * gravityEstimate.y + (1 - alpha) * raw.y,
          z: alpha * gravityEstimate.z + (1 - alpha) * raw.z,
        };
        gravitySamples += 1;
      }

      const minWarmup = config.minGravityWarmupSamples ?? 8;
      if (gravitySamples < minWarmup) {
        return { linear: null, source: 'GRAVITY_WARMUP', reliable: false };
      }

      const gMag = Math.hypot(gravityEstimate.x, gravityEstimate.y, gravityEstimate.z);
      if (!Number.isFinite(gMag) || gMag < 5 || gMag > 15) {
        return { linear: null, source: 'GRAVITY_UNRELIABLE', reliable: false };
      }

      return {
        linear: {
          x: raw.x - gravityEstimate.x,
          y: raw.y - gravityEstimate.y,
          z: raw.z - gravityEstimate.z,
        },
        source: 'ESTIMATED_GRAVITY',
        reliable: true,
      };
    }

    return { linear: null, source: 'UNAVAILABLE', reliable: false };
  }

  function evaluate(motionSample: any, orientationSample: any, timestampMs: number) {
    const now = Number.isFinite(timestampMs) ? timestampMs : 0;
    const { linear, source, reliable } = resolveLinearAcceleration(motionSample);

    if (!reliable || !linear) {
      return {
        available: false,
        source,
        worldZ: null as number | null,
        phase,
        triggered: false,
        gesture: null as string | null,
        commandName: null as string | null,
        codigo: null as number | null,
      };
    }

    const worldZ = projectLinearAccelerationToWorldZ(linear, orientationSample);
    if (worldZ === null || !Number.isFinite(worldZ)) {
      return {
        available: false,
        source,
        worldZ: null,
        phase,
        triggered: false,
        gesture: null,
        commandName: null,
        codigo: null,
      };
    }

    const threshold = config.shakeThresholdMs2 ?? 5.0;
    const brakeThreshold = threshold * (config.shakeBrakeRatio ?? 0.45);
    const minWindow = config.shakeMinWindowMs ?? 100;
    const maxWindow = config.shakeMaxWindowMs ?? 300;
    const lockoutMs = config.shakeLockoutMs ?? 800;

    if (now < lockoutUntilMs) {
      return {
        available: true,
        source,
        worldZ,
        phase: 'LOCKOUT',
        triggered: false,
        gesture: null,
        commandName: null,
        codigo: null,
      };
    }

    if (phase === 'LOCKOUT' && now >= lockoutUntilMs) {
      phase = 'IDLE';
    }

    if (phase === 'IDLE') {
      if (Math.abs(worldZ) >= threshold) {
        phase = 'IMPULSE';
        impulseDir = worldZ > 0 ? 1 : -1;
        impulseAtMs = now;
      }
      return { available: true, source, worldZ, phase, triggered: false, gesture: null, commandName: null, codigo: null };
    }

    if (phase === 'IMPULSE') {
      const elapsed = now - impulseAtMs;
      if (elapsed > maxWindow) {
        phase = 'IDLE';
        impulseDir = 0;
        return { available: true, source, worldZ, phase, triggered: false, gesture: null, commandName: null, codigo: null };
      }

      const isOppositeBrake = impulseDir > 0 ? worldZ <= -brakeThreshold : worldZ >= brakeThreshold;
      if (elapsed >= minWindow && isOppositeBrake) {
        const dir = impulseDir;
        phase = 'LOCKOUT';
        impulseDir = 0;
        lockoutUntilMs = now + lockoutMs;

        return {
          available: true,
          source,
          worldZ,
          phase: 'TRIGGERED',
          triggered: true,
          gesture: dir > 0 ? 'SACUDIDA_ARRIBA' : 'SACUDIDA_ABAJO',
          commandName: dir > 0 ? 'SUBIR_BRAZO' : 'BAJAR_BRAZO',
          codigo: dir > 0 ? 5 : 6,
        };
      }
    }

    return { available: true, source, worldZ, phase, triggered: false, gesture: null, commandName: null, codigo: null };
  }

  return { evaluate, reset, updateConfig };
}
