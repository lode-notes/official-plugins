import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Cue } from './transcript';
import { t } from './translate.js';

interface Asset {
  url: string;
  size: number;
  sha256: string;
}

declare const WHISPER_ENGINE: Asset;
declare const WHISPER_WORKER: string;

const model: Asset = {
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny-q5_1.bin',
  size: 32152673,
  sha256: '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7',
};
const assets = [WHISPER_ENGINE, model] as const;
const cacheName = 'lode-audio-transcription-whisper';

export const downloadMiB = Math.ceil(assets.reduce((total, asset) => total + asset.size, 0) / 1048576);

export async function whisperInstalled() {
  const cache = await caches.open(cacheName);
  return (await Promise.all(assets.map(({ url }) => cache.match(url)))).every(Boolean);
}

async function verify(asset: Asset, bytes: ArrayBuffer) {
  if (bytes.byteLength !== asset.size) throw new Error(t('The Whisper download has the wrong size.'));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== asset.sha256) throw new Error(t('The Whisper download failed its integrity check.'));
}

export async function downloadWhisper(cancel: AbortSignal, progress: (percent: number) => void) {
  const offline = new AbortController();
  const offlineError = new Error(t('Turn off Lode’s Offline mode to download Whisper.'));
  const signal = AbortSignal.any([cancel, offline.signal]);
  const unlisten = isTauri() ? await listen<boolean>('offline-mode-changed', ({ payload }) => {
    if (payload) offline.abort(offlineError);
  }) : undefined;
  try {
    if (isTauri() && await invoke<boolean>('offline_mode')) throw offlineError;
    const cache = await caches.open(cacheName);
    const total = assets.reduce((sum, asset) => sum + asset.size, 0);
    let loaded = 0;
    for (const asset of assets) {
      signal.throwIfAborted();
      if (!await cache.match(asset.url)) {
        const response = await fetch(asset.url, { signal, credentials: 'omit' });
        if (!response.ok || !response.body) throw new Error(t('Whisper download failed (HTTP {status}).', { status: response.status }));
        const buffer = new Uint8Array(asset.size);
        const reader = response.body.getReader();
        let offset = 0;
        let finished = false;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) {
              finished = true;
              break;
            }
            if (offset + value.length > buffer.length) throw new Error(t('The Whisper download is larger than expected.'));
            buffer.set(value, offset);
            offset += value.length;
            progress(Math.floor(100 * (loaded + offset) / total));
          }
        } finally {
          if (!finished) await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
        if (offset !== buffer.length) throw new Error(t('The Whisper download ended early.'));
        await verify(asset, buffer.buffer);
        signal.throwIfAborted();
        await cache.put(asset.url, new Response(buffer));
      }
      loaded += asset.size;
      progress(Math.floor(100 * loaded / total));
    }
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    unlisten?.();
  }
}

export async function transcribe(recording: Blob, language: string, signal: AbortSignal, progress: (percent: number) => void): Promise<Cue[]> {
  const encoded = await recording.arrayBuffer();
  signal.throwIfAborted();
  const decoder = new OfflineAudioContext(1, 1, 16000);
  const decoded = await decoder.decodeAudioData(encoded).catch(() => {
    throw new Error(t('This desktop WebView could not decode the recording. Try a WAV or MP3 copy.'));
  });
  signal.throwIfAborted();
  if (decoded.duration > 3600) throw new Error(t('Split recordings longer than 60 minutes before transcribing.'));
  const audio = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const samples = decoded.getChannelData(channel);
    for (let index = 0; index < samples.length; index++) audio[index] += samples[index] / decoded.numberOfChannels;
  }
  const cache = await caches.open(cacheName);
  const [engine, modelBytes] = await Promise.all(assets.map(async (asset) => {
    const response = await cache.match(asset.url);
    if (!response) throw new Error(t('Download Whisper before transcribing.'));
    const bytes = await response.arrayBuffer();
    try { await verify(asset, bytes); }
    catch (error) {
      await cache.delete(asset.url);
      throw error;
    }
    return bytes;
  }));
  signal.throwIfAborted();

  const url = URL.createObjectURL(new Blob([WHISPER_WORKER], { type: 'text/javascript' }));
  const workerEvents = new AbortController();
  try {
    const worker = new Worker(url);
    try {
      return await new Promise<Cue[]>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true, signal: workerEvents.signal });
        worker.onerror = (event) => reject(new Error(event.message || t('The Whisper worker failed to start.')));
        worker.onmessageerror = () => reject(new Error(t('Could not read the Whisper worker response.')));
        worker.onmessage = ({ data }) => {
          if (typeof data.progress === 'number') progress(data.progress);
          else if (data.error) reject(new Error(data.error));
          else resolve((data.cues as Cue[]).filter(({ start, end, text }) =>
            Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end > start && text.trim()));
        };
        worker.postMessage({ engine, model: modelBytes, audio, language }, [engine, modelBytes, audio.buffer]);
      });
    } finally {
      worker.terminate();
    }
  } finally {
    workerEvents.abort();
    URL.revokeObjectURL(url);
  }
}
