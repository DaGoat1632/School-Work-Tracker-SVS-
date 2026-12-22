export const DEFAULT_VOICE_RATE = 1;
export const DEFAULT_VOICE_PITCH = 1.15;
export const VOICE_RATE_MIN = 0.7;
export const VOICE_RATE_MAX = 1.4;
export const DEFAULT_VOICE_NAME = "Onyx";
export const VOICE_PREVIEW_LINE = "You've got your lab report due tonight. Want to start it at 6?";
export const PCM_SAMPLE_RATE = 24000;

export type SpeakOptions = {
  rate?: number;
};

export type SpeakResult = {
  ok: boolean;
  voiceName: string;
  source?: "openai";
  reason?: string;
};

let heldGain: GainNode | null = null;
let heldSource: AudioBufferSourceNode | null = null;
let speakAbort: AbortController | null = null;
let audioCtx: AudioContext | null = null;

export function clampVoiceRate(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOICE_RATE;
  return Math.min(VOICE_RATE_MAX, Math.max(VOICE_RATE_MIN, value));
}

export function canSpeak(): boolean {
  if (typeof window === "undefined") return false;
  const extra = window as unknown as { webkitAudioContext?: typeof AudioContext };
  return Boolean(window.AudioContext || extra.webkitAudioContext || window.Audio);
}

export function unlockAudio() {
  if (typeof window === "undefined") return;
  const extra = window as unknown as { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? extra.webkitAudioContext;
  if (!Ctor) return;
  audioCtx = audioCtx ?? new Ctor({ sampleRate: PCM_SAMPLE_RATE });
  if (audioCtx.state === "suspended") void audioCtx.resume();
}

export function stopSpeaking() {
  speakAbort?.abort();
  speakAbort = null;
  try {
    heldSource?.stop();
  } catch {
    // Already stopped.
  }
  heldSource = null;
  if (heldGain) {
    try {
      heldGain.gain.value = 0;
      heldGain.disconnect();
    } catch {
      // Already disconnected.
    }
  }
  heldGain = null;
}

function int16ToFloat32(bytes: Uint8Array): Float32Array {
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  const floats = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    floats[i] = samples[i] / 32768;
  }
  return floats;
}

async function playPcmStream(response: Response, ac: AbortController): Promise<SpeakResult> {
  const reader = response.body?.getReader();
  if (!reader) return { ok: false, voiceName: "" };
  unlockAudio();
  if (!audioCtx) return { ok: false, voiceName: "" };
  if (audioCtx.state === "suspended") await audioCtx.resume();
  const gain = audioCtx.createGain();
  gain.connect(audioCtx.destination);
  heldGain = gain;
  let leftover = new Uint8Array(0);
  let nextTime = audioCtx.currentTime + 0.04;
  let lastSource: AudioBufferSourceNode | null = null;
  let played = false;
  try {
    while (!ac.signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.length) continue;
      const joined = new Uint8Array(leftover.length + value.length);
      joined.set(leftover);
      joined.set(value, leftover.length);
      const even = joined.byteLength - (joined.byteLength % 2);
      leftover = even < joined.byteLength ? joined.slice(even) : new Uint8Array(0);
      if (even < 2) continue;
      const pcm = joined.slice(0, even);
      const floats = int16ToFloat32(pcm);
      const buf = audioCtx.createBuffer(1, floats.length, PCM_SAMPLE_RATE);
      buf.getChannelData(0).set(floats);
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(gain);
      if (nextTime < audioCtx.currentTime) nextTime = audioCtx.currentTime;
      src.start(nextTime);
      nextTime += buf.duration;
      heldSource = src;
      lastSource = src;
      played = true;
    }
  } finally {
    reader.releaseLock();
  }
  if (!played || ac.signal.aborted || !lastSource) {
    return { ok: false, voiceName: "" };
  }
  return await new Promise((resolve) => {
    lastSource.onended = () => {
      if (heldGain === gain) {
        try {
          gain.disconnect();
        } catch {
          // Already disconnected.
        }
        heldGain = null;
      }
      if (heldSource === lastSource) heldSource = null;
      resolve({ ok: true, voiceName: DEFAULT_VOICE_NAME, source: "openai" });
    };
  });
}

async function playServerSpeech(text: string, ac: AbortController, options: SpeakOptions): Promise<SpeakResult> {
  const response = await fetch("/api/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      rate: options.rate ?? DEFAULT_VOICE_RATE,
    }),
    signal: ac.signal,
  });
  if (!response.ok) {
    let reason = `http_${response.status}`;
    try {
      const err = (await response.json()) as { error?: string };
      if (err.error) reason = err.error;
    } catch {
      // Keep the status code.
    }
    return { ok: false, voiceName: "", reason };
  }
  return playPcmStream(response, ac);
}

export async function speakText(text: string, options: SpeakOptions = {}): Promise<SpeakResult> {
  const spoken = text.trim();
  if (!spoken) return { ok: false, voiceName: "" };
  stopSpeaking();
  const ac = new AbortController();
  speakAbort = ac;
  unlockAudio();
  try {
    return await playServerSpeech(spoken, ac, options);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, voiceName: "" };
    }
    return { ok: false, voiceName: "" };
  }
}
