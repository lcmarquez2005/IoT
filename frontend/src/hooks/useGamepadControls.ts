import { useEffect, useRef } from 'react';

interface GamepadControlsProps {
  onCommand: (codigo: number, nombre: string) => void;
  onStartContinuous?: (codigo: number, nombre: string) => void;
  onStopContinuous?: () => void;
  enabled?: boolean;
}

interface MovementCommand {
  code: number;
  name: string;
}

const STICK_DEADZONE = 0.35;
const TRIGGER_THRESHOLD = 0.45;

function readActiveMovement(gp: Gamepad): MovementCommand | null {
  const lx = gp.axes[0] ?? 0;
  const ly = gp.axes[1] ?? 0;
  const rx = gp.axes[2] ?? 0;
  const ry = gp.axes[3] ?? 0;

  const btn = (idx: number) => Boolean(gp.buttons[idx]?.pressed);
  const trig = (idx: number) => (gp.buttons[idx]?.value ?? 0) > TRIGGER_THRESHOLD;

  // 1. D-Pad (prioridad digital)
  if (btn(12)) return { code: 1, name: 'AVANZAR' };
  if (btn(13)) return { code: 2, name: 'RETROCEDER' };
  if (btn(14)) return { code: 3, name: 'GIRAR_IZQUIERDA' };
  if (btn(15)) return { code: 4, name: 'GIRAR_DERECHA' };

  // 2. Bumpers / Triggers para brazo y torreta
  if (trig(7)) return { code: 5, name: 'SUBIR_BRAZO' };
  if (trig(6)) return { code: 6, name: 'BAJAR_BRAZO' };
  if (btn(5)) return { code: 7, name: 'ROTAR_DERECHA' };
  if (btn(4)) return { code: 8, name: 'ROTAR_IZQUIERDA' };

  // 3. Stick izquierdo: traslación / giro
  const absLx = Math.abs(lx);
  const absLy = Math.abs(ly);
  if (absLx > STICK_DEADZONE || absLy > STICK_DEADZONE) {
    if (absLy >= absLx) {
      return ly < 0 ? { code: 1, name: 'AVANZAR' } : { code: 2, name: 'RETROCEDER' };
    }
    return lx < 0 ? { code: 3, name: 'GIRAR_IZQUIERDA' } : { code: 4, name: 'GIRAR_DERECHA' };
  }

  // 4. Stick derecho: brazo (eje Y) y torreta (eje X)
  const absRx = Math.abs(rx);
  const absRy = Math.abs(ry);
  if (absRx > STICK_DEADZONE || absRy > STICK_DEADZONE) {
    if (absRy >= absRx) {
      return ry < 0 ? { code: 5, name: 'SUBIR_BRAZO' } : { code: 6, name: 'BAJAR_BRAZO' };
    }
    return rx > 0 ? { code: 7, name: 'ROTAR_DERECHA' } : { code: 8, name: 'ROTAR_IZQUIERDA' };
  }

  return null;
}

/**
 * Hook silencioso para control Xbox (Gamepad API estándar) sin elementos de UI.
 * Toda la actividad y diagnóstico se registra únicamente en console.log.
 */
export function useGamepadControls({
  onCommand,
  onStartContinuous,
  onStopContinuous,
  enabled = true,
}: GamepadControlsProps) {
  const callbacksRef = useRef({ onCommand, onStartContinuous, onStopContinuous });
  callbacksRef.current = { onCommand, onStartContinuous, onStopContinuous };

  const activeMoveCodeRef = useRef<number | null>(null);
  const prevAuxButtonsRef = useRef<Record<number, boolean>>({});

  useEffect(() => {
    const onConnected = (e: GamepadEvent) => {
      console.log('[Gamepad] Conectado:', {
        index: e.gamepad.index,
        id: e.gamepad.id,
        mapping: e.gamepad.mapping,
        axes: e.gamepad.axes.length,
        buttons: e.gamepad.buttons.length,
      });
    };

    const onDisconnected = (e: GamepadEvent) => {
      console.log('[Gamepad] Desconectado:', {
        index: e.gamepad.index,
        id: e.gamepad.id,
      });
      if (activeMoveCodeRef.current !== null) {
        activeMoveCodeRef.current = null;
        if (callbacksRef.current.onStopContinuous) {
          callbacksRef.current.onStopContinuous();
        } else {
          callbacksRef.current.onCommand(9, 'DETENER');
        }
      }
      prevAuxButtonsRef.current = {};
    };

    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);
    return () => {
      window.removeEventListener('gamepadconnected', onConnected);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      activeMoveCodeRef.current = null;
      prevAuxButtonsRef.current = {};
      return;
    }

    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }

    let rafId = 0;

    const auxButtons: Array<{ idx: number; code: number; name: string; label: string }> = [
      { idx: 1, code: 9, name: 'DETENER', label: 'B' },
      { idx: 0, code: 10, name: 'ENCENDER', label: 'A' },
      { idx: 9, code: 10, name: 'ENCENDER', label: 'Start' },
      { idx: 2, code: 11, name: 'TOGGLE_MUSIC', label: 'X' },
      { idx: 3, code: 12, name: 'TOGGLE_LIGHT', label: 'Y' },
    ];

    const poll = () => {
      const pads = navigator.getGamepads();
      const gp = Array.from(pads).find((p): p is Gamepad => Boolean(p && p.connected));

      if (gp) {
        // Flanco de subida para botones auxiliares / paro
        for (const aux of auxButtons) {
          const isPressed = Boolean(gp.buttons[aux.idx]?.pressed);
          const wasPressed = Boolean(prevAuxButtonsRef.current[aux.idx]);
          prevAuxButtonsRef.current[aux.idx] = isPressed;

          if (isPressed && !wasPressed) {
            console.log(`[Gamepad] Botón ${aux.label} → ${aux.code} (${aux.name})`);
            if (aux.code === 9) {
              activeMoveCodeRef.current = null;
              if (callbacksRef.current.onStopContinuous) {
                callbacksRef.current.onStopContinuous();
              } else {
                callbacksRef.current.onCommand(9, 'DETENER');
              }
            } else {
              callbacksRef.current.onCommand(aux.code, aux.name);
            }
          }
        }

        // Movimiento continuo (sticks, D-Pad, triggers/bumpers)
        const nextMove = readActiveMovement(gp);
        const nextCode = nextMove ? nextMove.code : null;

        if (nextCode !== activeMoveCodeRef.current) {
          activeMoveCodeRef.current = nextCode;
          if (nextMove) {
            console.log(`[Gamepad] Movimiento → ${nextMove.code} (${nextMove.name})`);
            if (callbacksRef.current.onStartContinuous) {
              callbacksRef.current.onStartContinuous(nextMove.code, nextMove.name);
            } else {
              callbacksRef.current.onCommand(nextMove.code, nextMove.name);
            }
          } else {
            console.log('[Gamepad] Reposo → 9 (DETENER)');
            if (callbacksRef.current.onStopContinuous) {
              callbacksRef.current.onStopContinuous();
            } else {
              callbacksRef.current.onCommand(9, 'DETENER');
            }
          }
        }
      }

      rafId = requestAnimationFrame(poll);
    };

    rafId = requestAnimationFrame(poll);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [enabled]);
}
