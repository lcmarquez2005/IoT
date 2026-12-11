/**
 * Árbitro centralizado de las 4 modalidades de entrada en CONTROL + Gemelo Digital.
 */
export const CONTROL_SOURCES = {
  MANUAL: 'MANUAL',
  CV: 'CV',
  SENSORES: 'SENSORES',
  VOZ_IA: 'VOZ_IA',
} as const;

export type ControlSource = (typeof CONTROL_SOURCES)[keyof typeof CONTROL_SOURCES];

const SOURCE_ORIGIN_TAGS: Record<ControlSource, string> = {
  MANUAL: 'CONTROL_MANUAL',
  CV: 'CONTROL_CV',
  SENSORES: 'CONTROL_SENSORES',
  VOZ_IA: 'CONTROL_VOZ_IA',
};

export interface VoiceProposal {
  transcripcion: string;
  codigo: string;
  codigo_numerico: number;
  duracion_ms: number;
  razon: string;
  proveedor: string;
  latencia_ms: number;
}

export interface ArbiterSnapshot {
  activeSource: ControlSource;
  pendingVoiceProposal: VoiceProposal | null;
}

export class ControlArbiter {
  activeSource: ControlSource;
  onDispatchCommand: ((cmd: { codigo: number; nombre: string; durationMs?: number | null; continuous?: boolean; origin: string }) => Promise<any>) | null;
  onSourceDeactivate: ((prev: ControlSource) => Promise<void> | void) | null;
  onSourceActivate: ((next: ControlSource) => Promise<void> | void) | null;
  onStateChange: ((snap: ArbiterSnapshot) => void) | null;
  onLog: ((level: string, message: string) => void) | null;
  pendingVoiceProposal: VoiceProposal | null = null;

  constructor({
    initialSource = CONTROL_SOURCES.MANUAL,
    onDispatchCommand = null,
    onSourceDeactivate = null,
    onSourceActivate = null,
    onStateChange = null,
    onLog = null,
  }: {
    initialSource?: ControlSource;
    onDispatchCommand?: ControlArbiter['onDispatchCommand'];
    onSourceDeactivate?: ControlArbiter['onSourceDeactivate'];
    onSourceActivate?: ControlArbiter['onSourceActivate'];
    onStateChange?: ControlArbiter['onStateChange'];
    onLog?: ControlArbiter['onLog'];
  } = {}) {
    this.activeSource = Object.values(CONTROL_SOURCES).includes(initialSource)
      ? initialSource
      : CONTROL_SOURCES.MANUAL;
    this.onDispatchCommand = onDispatchCommand;
    this.onSourceDeactivate = onSourceDeactivate;
    this.onSourceActivate = onSourceActivate;
    this.onStateChange = onStateChange;
    this.onLog = onLog;
  }

  getSnapshot(): ArbiterSnapshot {
    return {
      activeSource: this.activeSource,
      pendingVoiceProposal: this.pendingVoiceProposal ? { ...this.pendingVoiceProposal } : null,
    };
  }

  async setActiveSource(nextSource: ControlSource) {
    if (!Object.values(CONTROL_SOURCES).includes(nextSource)) {
      throw new Error(`Fuente de control desconocida: ${nextSource}`);
    }
    if (nextSource === this.activeSource) {
      return this.activeSource;
    }

    const prevSource = this.activeSource;
    this.pendingVoiceProposal = null;

    if (typeof this.onSourceDeactivate === 'function') {
      await this.onSourceDeactivate(prevSource);
    }

    if (typeof this.onDispatchCommand === 'function') {
      await this.onDispatchCommand({
        codigo: 9,
        nombre: 'DETENER',
        origin: 'CAMBIO_FUENTE',
      });
    }

    this.activeSource = nextSource;

    if (typeof this.onSourceActivate === 'function') {
      await this.onSourceActivate(nextSource);
    }

    this._emitLog('INFO', `Modalidad cambiada: ${prevSource} → ${nextSource} (STOP emitido).`);
    this._emitState();
    return this.activeSource;
  }

  async submitFromSource(
    source: ControlSource,
    {
      codigo,
      nombre = '',
      durationMs = null,
      continuous = false,
    }: { codigo: number; nombre?: string; durationMs?: number | null; continuous?: boolean },
  ) {
    const code = Number(codigo);
    if (code === 9) {
      this.pendingVoiceProposal = null;
      this._emitState();
      if (typeof this.onDispatchCommand === 'function') {
        return this.onDispatchCommand({
          codigo: 9,
          nombre: 'DETENER',
          origin: `${SOURCE_ORIGIN_TAGS[source] || 'STOP'}_PRIORITARIO`,
        });
      }
      return { ok: true };
    }

    if (source !== this.activeSource) {
      this._emitLog('WARN', `Comando ${codigo} ignorado porque la fuente activa es ${this.activeSource}, no ${source}.`);
      return { ok: false, blockedByArbiter: true, activeSource: this.activeSource };
    }

    if (source === CONTROL_SOURCES.VOZ_IA) {
      this._emitLog('WARN', 'VOZ_IA requiere stageVoiceProposal + confirmVoiceProposal antes de ejecutar.');
      return { ok: false, requiresConfirmation: true };
    }

    if (typeof this.onDispatchCommand === 'function') {
      return this.onDispatchCommand({
        codigo: code,
        nombre,
        durationMs,
        continuous,
        origin: SOURCE_ORIGIN_TAGS[source] || source,
      });
    }
    return { ok: true };
  }

  stageVoiceProposal(proposal: any) {
    if (!proposal || !proposal.valido || !Number.isInteger(Number(proposal.codigo_numerico))) {
      this.pendingVoiceProposal = null;
      this._emitState();
      return { ok: false, reason: proposal?.razon || 'Propuesta IA inválida o rechazada' };
    }
    this.pendingVoiceProposal = {
      transcripcion: String(proposal.transcripcion || '').trim(),
      codigo: String(proposal.codigo || '').trim().toUpperCase(),
      codigo_numerico: Number(proposal.codigo_numerico),
      duracion_ms: Number(proposal.duracion_ms || 800),
      razon: String(proposal.razon || ''),
      proveedor: String(proposal.proveedor || ''),
      latencia_ms: Number(proposal.latencia_ms || 0),
    };
    this._emitState();
    return { ok: true, proposal: { ...this.pendingVoiceProposal } };
  }

  discardVoiceProposal() {
    this.pendingVoiceProposal = null;
    this._emitState();
  }

  async confirmVoiceProposal() {
    if (this.activeSource !== CONTROL_SOURCES.VOZ_IA) {
      return { ok: false, reason: 'Cambia la modalidad activa a VOZ_IA para confirmar.' };
    }
    if (!this.pendingVoiceProposal) {
      return { ok: false, reason: 'No hay propuesta de voz pendiente por confirmar.' };
    }
    const proposal = this.pendingVoiceProposal;
    this.pendingVoiceProposal = null;
    this._emitState();

    if (typeof this.onDispatchCommand === 'function') {
      return this.onDispatchCommand({
        codigo: proposal.codigo_numerico,
        nombre: proposal.codigo,
        durationMs: proposal.duracion_ms,
        origin: SOURCE_ORIGIN_TAGS.VOZ_IA,
      });
    }
    return { ok: true, proposal };
  }

  private _emitState() {
    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.getSnapshot());
    }
  }

  private _emitLog(level: string, message: string) {
    if (typeof this.onLog === 'function') {
      this.onLog(level, message);
    }
  }
}
