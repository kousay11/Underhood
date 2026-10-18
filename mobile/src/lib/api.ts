// Client for the agent backend (backend/garage_agent/api.py).
import { fetch as expoFetch } from 'expo/fetch';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { Settings } from './storage';
import type { DiagnoseRequest, Health, Job } from './types';

function base(s: Settings): string {
  return s.apiUrl.trim().replace(/\/+$/, '');
}

// one object per key: image sources compare headers by identity, a new object each render would refetch the image
const headerCache = new Map<string, Record<string, string>>();
function headers(s: Settings): Record<string, string> {
  let h = headerCache.get(s.apiKey);
  if (!h) {
    h = s.apiKey ? { 'X-API-Key': s.apiKey } : {};
    headerCache.set(s.apiKey, h);
  }
  return h;
}

async function getJson<T>(s: Settings, path: string, timeoutMs = 15000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(base(s) + path, { headers: headers(s), signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  health: (s: Settings) => getJson<Health>(s, '/api/health', 8000),
  makes: (s: Settings) => getJson<{ key: string; name: string }[]>(s, '/api/catalog/makes'),
  models: (s: Settings, make: string) =>
    getJson<{ key: string; name: string; years: number[] }[]>(s, `/api/catalog/models?make=${encodeURIComponent(make)}`),
  job: (s: Settings, id: string) => getJson<Job>(s, `/api/diagnoses/${id}`),
  photoUrl: (s: Settings, id: string, raw = false) => `${base(s)}/api/diagnoses/${id}/photo${raw ? '?raw=1' : ''}`,
  spectrogramUrl: (s: Settings, id: string) => `${base(s)}/api/diagnoses/${id}/spectrogram.png`,
  audioUrl: (s: Settings, id: string) => `${base(s)}/api/diagnoses/${id}/audio`,
  pdfUrl: (s: Settings, id: string) => `${base(s)}/api/diagnoses/${id}/report.pdf`,
  headers,

  async createDiagnosis(s: Settings, req: DiagnoseRequest, photoUri?: string | null, audioUri?: string | null) {
    const form = new FormData();
    form.append('payload', JSON.stringify(req));
    if (photoUri) await appendFile(form, 'photo', photoUri, 'dashboard.jpg');
    if (audioUri) await appendFile(form, 'audio', audioUri, Platform.OS === 'web' ? 'engine.webm' : 'engine.m4a');
    const doFetch = Platform.OS === 'web' ? fetch : (expoFetch as unknown as typeof fetch);
    const res = await doFetch(base(s) + '/api/diagnoses', { method: 'POST', body: form, headers: headers(s) });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return (await res.json()) as { id: string; status: string };
  },

  /** Download the work order and open the share sheet (native) or a new tab (web). */
  async sharePdf(s: Settings, id: string) {
    const url = api.pdfUrl(s, id);
    if (Platform.OS === 'web') {
      const res = await fetch(url, { headers: headers(s) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blobUrl = URL.createObjectURL(await res.blob());
      window.open(blobUrl, '_blank');
      return;
    }
    const res = await expoFetch(url, { headers: headers(s) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const file = new File(Paths.cache, `ordre_de_travail_${id}.pdf`);
    if (file.exists) file.delete();
    file.create();
    file.write(await res.bytes());
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'PDF' });
    }
  },
};

const EXT: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic',
  'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a',
  'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/aac': '.aac',
};

async function appendFile(form: FormData, field: string, uri: string, fallbackName: string) {
  if (Platform.OS === 'web') {
    // web: picker / recorder give blob: or data: URIs
    const blob = await (await fetch(uri)).blob();
    const ext = EXT[blob.type.split(';')[0]] ?? fallbackName.slice(fallbackName.lastIndexOf('.'));
    form.append(field, blob, fallbackName.replace(/\.[^.]+$/, ext));
    return;
  }
  // native: expo/fetch sends expo-file-system File objects as multipart parts (name = file name)
  const file = new File(uri);
  form.append(field, file as unknown as Blob, file.name || fallbackName);
}
