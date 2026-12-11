/**
 * Módulo de captura de audio y análisis de onda (Práctica 5.3 / 5.4).
 */
import { AUDIO_LIMITS } from './config';

export class AudioManager {
  maxDurationMs: number;
  maxBytes: number;
  onProgress: ((elapsedSeconds: number, maxSeconds: number) => void) | null;
  onAutoStop: (() => void) | null;
  onWaveform: ((samples: Uint8Array) => void) | null;

  stream: MediaStream | null = null;
  recorder: MediaRecorder | null = null;
  chunks: Blob[] = [];
  mimeType = '';
  startTime = 0;
  maxTimer: ReturnType<typeof setTimeout> | null = null;
  progressTimer: ReturnType<typeof setInterval> | null = null;
  rafId: number | null = null;
  audioContext: AudioContext | null = null;
  analyser: AnalyserNode | null = null;
  isRecording = false;
  cancelled = false;

  constructor({
    maxDurationMs = AUDIO_LIMITS.maxDurationMs,
    maxBytes = AUDIO_LIMITS.maxBytes,
    onProgress = null,
    onAutoStop = null,
    onWaveform = null,
  }: {
    maxDurationMs?: number;
    maxBytes?: number;
    onProgress?: AudioManager['onProgress'];
    onAutoStop?: AudioManager['onAutoStop'];
    onWaveform?: AudioManager['onWaveform'];
  } = {}) {
    this.maxDurationMs = maxDurationMs;
    this.maxBytes = maxBytes;
    this.onProgress = onProgress;
    this.onAutoStop = onAutoStop;
    this.onWaveform = onWaveform;
  }

  static isSupported(): boolean {
    return Boolean(
      typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === 'function' &&
        typeof MediaRecorder !== 'undefined',
    );
  }

  static selectSupportedMimeType(): string {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    for (const mime of AUDIO_LIMITS.preferredMimeTypes) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return '';
  }

  async startRecording() {
    if (this.isRecording) return;
    if (!AudioManager.isSupported()) {
      throw new Error('Este navegador o contexto no soporta captura de micrófono (requiere HTTPS o localhost).');
    }

    this.cancelled = false;
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const chosenMime = AudioManager.selectSupportedMimeType();
    this.recorder = chosenMime
      ? new MediaRecorder(this.stream, { mimeType: chosenMime })
      : new MediaRecorder(this.stream);
    this.mimeType = this.recorder.mimeType || chosenMime || 'audio/webm';

    this.recorder.addEventListener('dataavailable', (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    });

    this._setupAnalyser();
    this.startTime = performance.now();
    this.isRecording = true;
    this.recorder.start(200);

    this.progressTimer = setInterval(() => {
      const elapsed = Math.min(this.maxDurationMs, performance.now() - this.startTime);
      if (typeof this.onProgress === 'function') {
        this.onProgress(elapsed / 1000, this.maxDurationMs / 1000);
      }
    }, 100);

    this.maxTimer = setTimeout(() => {
      if (this.isRecording && typeof this.onAutoStop === 'function') {
        this.onAutoStop();
      }
    }, this.maxDurationMs);
  }

  stopRecording(): Promise<{ cancelled: boolean; blob: Blob | null; durationS: number; mimeType: string }> {
    return new Promise((resolve, reject) => {
      if (!this.recorder || !this.isRecording) {
        this._cleanup();
        reject(new Error('No hay grabación activa.'));
        return;
      }

      const elapsedS = Math.min(this.maxDurationMs / 1000, (performance.now() - this.startTime) / 1000);
      const recorder = this.recorder;

      recorder.addEventListener(
        'stop',
        () => {
          const wasCancelled = this.cancelled;
          const cleanMime = (this.mimeType || 'audio/webm').split(';')[0].trim();
          const blob = new Blob(this.chunks, { type: cleanMime });
          this._cleanup();

          if (wasCancelled) {
            resolve({ cancelled: true, blob: null, durationS: 0, mimeType: cleanMime });
            return;
          }
          if (blob.size === 0) {
            reject(new Error('La grabación está vacía.'));
            return;
          }
          if (blob.size > this.maxBytes) {
            reject(new Error(`El audio excede el límite de ${Math.round(this.maxBytes / 1024)} KB.`));
            return;
          }
          resolve({ cancelled: false, blob, durationS: Number(elapsedS.toFixed(2)), mimeType: cleanMime });
        },
        { once: true },
      );

      try {
        recorder.stop();
      } catch (err) {
        this._cleanup();
        reject(err);
      }
    });
  }

  cancelRecording() {
    this.cancelled = true;
    if (this.recorder && this.isRecording) {
      try {
        this.recorder.stop();
      } catch {
        this._cleanup();
      }
    } else {
      this._cleanup();
    }
  }

  private _setupAnalyser() {
    if (typeof window === 'undefined' || !this.stream) return;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.audioContext = new AudioCtx();
      const source = this.audioContext.createMediaStreamSource(this.stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 256;
      source.connect(this.analyser);

      const buffer = new Uint8Array(this.analyser.frequencyBinCount);
      const tick = () => {
        if (!this.isRecording || !this.analyser) return;
        this.analyser.getByteTimeDomainData(buffer);
        if (typeof this.onWaveform === 'function') {
          this.onWaveform(buffer);
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    } catch {
      // Continuar sin visualización si AudioContext falla
    }
  }

  private _cleanup() {
    this.isRecording = false;
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
    if (this.progressTimer) {
      clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignorar
        }
      }
      this.stream = null;
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch {
        // Ignorar
      }
      this.audioContext = null;
      this.analyser = null;
    }
    this.recorder = null;
    this.chunks = [];
  }
}
