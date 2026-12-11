/**
 * Cliente desacoplado para el servicio auxiliar FastAPI (/voice/interpret y /voice/health).
 */
import { DEFAULT_NETWORK_CONFIG } from './config';

export class AiClient {
  voiceBaseUrl: string;
  voiceToken: string;
  timeoutMs: number;

  constructor({
    voiceBaseUrl,
    voiceToken = '',
    timeoutMs = DEFAULT_NETWORK_CONFIG.aiTimeoutMs,
  }: {
    voiceBaseUrl: string;
    voiceToken?: string;
    timeoutMs?: number;
  }) {
    this.voiceBaseUrl = String(voiceBaseUrl || '').replace(/\/+$/, '');
    this.voiceToken = String(voiceToken || '').trim();
    this.timeoutMs = timeoutMs;
  }

  updateSettings({ voiceBaseUrl, voiceToken }: { voiceBaseUrl?: string; voiceToken?: string }) {
    if (voiceBaseUrl !== undefined) {
      this.voiceBaseUrl = String(voiceBaseUrl).replace(/\/+$/, '');
    }
    if (voiceToken !== undefined) {
      this.voiceToken = String(voiceToken).trim();
    }
  }

  async checkHealth() {
    return this._fetchJson(`${this.voiceBaseUrl}/voice/health`, {
      method: 'GET',
      timeoutMs: 5000,
    });
  }

  async interpretAudio({
    blob,
    mimeType,
    durationS,
    provider = 'gemini',
  }: {
    blob: Blob;
    mimeType: string;
    durationS: number;
    provider?: string;
  }) {
    const form = new FormData();
    const ext = (mimeType || 'audio/webm').split('/')[1] || 'webm';
    form.append('provider', provider);
    form.append('duration_s', String(durationS ?? 0));
    form.append('audio', blob, `voz.${ext}`);

    return this._fetchJson(`${this.voiceBaseUrl}/voice/interpret`, {
      method: 'POST',
      body: form,
    });
  }

  async interpretText({ textInput, provider = 'gemini' }: { textInput: string; provider?: string }) {
    const form = new FormData();
    form.append('provider', provider);
    form.append('duration_s', '0');
    form.append('text_input', String(textInput || '').trim());

    return this._fetchJson(`${this.voiceBaseUrl}/voice/interpret`, {
      method: 'POST',
      body: form,
    });
  }

  private async _fetchJson(
    url: string,
    { method, body = undefined, timeoutMs = this.timeoutMs }: { method: string; body?: BodyInit; timeoutMs?: number },
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.voiceToken) {
      headers['X-Voice-Token'] = this.voiceToken;
    }

    try {
      const response = await fetch(url, {
        method,
        headers,
        body,
        signal: controller.signal,
      });

      const rawText = await response.text();
      let data: any = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          return { ok: false, status: response.status, isQuota: false, error: 'Respuesta JSON inválida del servicio IA', data: null };
        }
      }

      if (!response.ok) {
        const detail = data?.detail || `HTTP ${response.status}`;
        return {
          ok: false,
          status: response.status,
          isQuota: response.status === 429,
          error: typeof detail === 'string' ? detail : JSON.stringify(detail),
          data,
        };
      }

      return { ok: true, status: response.status, isQuota: false, data, error: null };
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        isQuota: false,
        error: isAbort ? `Timeout (${timeoutMs} ms) consultando IA` : `${err?.name || 'Error'}: ${err?.message || 'Red'}`,
        data: null,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
