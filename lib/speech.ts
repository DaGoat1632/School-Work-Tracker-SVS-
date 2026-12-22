export const DEFAULT_VOICE_RATE = 1;
export const DEFAULT_VOICE_PITCH = 1.15;
export const VOICE_RATE_MIN = 0.7;
export const VOICE_RATE_MAX = 1.4;
export const DEFAULT_VOICE_NAME = "Ara";
export const VOICE_PREVIEW_LINE = "You've got your lab report due tonight. Want to start it at 6?";

export const PREFERRED_VOICE_NAMES = [
  "Leo",
  "Samantha",
  "Google US English",
  "Microsoft Aria Online (Natural) - English (United States)",
  "Microsoft Zira - English (United States)",
  "Google UK English Female",
  "Karen",
  "Moira",
  "Tessa",
  "Fiona",
  "Victoria",
  "Allison",
  "Ava",
  "Susan",
  "Nicky",
  "Samantha Compact",
];

const NOVELTY_VOICE =
  /\b(zarvox|albert|bad news|good news|bells|boing|bubbles|cellos|deranged|fred|hysterical|junior|kathy|pipe organ|trinoids|whisper|ralph|bruce|jester|superstar|bahh|wobble)\b/i;
const WARM_VOICE =
  /\b(leo|samantha|karen|moira|tessa|fiona|victoria|allison|ava|susan|nicky|zira|aria|jenny|sara|sonia|female)\b/i;
const SUPERSEDED_DEFAULT = /^(alex|fred|samantha)\b/i;

export type SpeechVoiceLike = {
  name: string;
  lang: string;
  voiceURI: string;
  default?: boolean;
  localService?: boolean;
};

export type SpeakOptions = {
  voiceURI?: string;
  rate?: number;
  pitch?: number;
  voiceName?: string;
  grokVoice?: string;
};

export type SpeakResult = {
  ok: boolean;
  voiceName: string;
  source?: "grok" | "device";
  reason?: string;
};

let heldUtterance: SpeechSynthesisUtterance | null = null;
let heldAudio: HTMLAudioElement | null = null;
let heldSource: AudioBufferSourceNode | null = null;
let speakAbort: AbortController | null = null;
let audioCtx: AudioContext | null = null;

export function clampVoiceRate(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOICE_RATE;
  return Math.min(VOICE_RATE_MAX, Math.max(VOICE_RATE_MIN, value));
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function englishVoices<T extends SpeechVoiceLike>(voices: T[]): T[] {
  return voices.filter((voice) => voice.lang.toLowerCase().startsWith("en"));
}

export function isNoveltyVoice(name: string): boolean {
  return NOVELTY_VOICE.test(name);
}

function nameMatches(voiceName: string, wanted: string): boolean {
  const left = voiceName.toLowerCase();
  const right = wanted.toLowerCase();
  return left === right || left.startsWith(right) || left.includes(right);
}

export function pickDefaultVoice<T extends SpeechVoiceLike>(voices: T[]): T | null {
  const english = englishVoices(voices);
  const pool = english.length ? english : voices;
  if (!pool.length) return null;
  const usable = pool.filter((voice) => !isNoveltyVoice(voice.name));
  const source = usable.length ? usable : pool;
  for (const name of PREFERRED_VOICE_NAMES) {
    const hit = source.find((voice) => nameMatches(voice.name, name));
    if (hit) return hit;
  }
  const warm = source.find((voice) => WARM_VOICE.test(voice.name));
  if (warm) return warm;
  const localUs = source.find(
    (voice) =>
      voice.lang.toLowerCase().startsWith("en-us") &&
      voice.localService !== false &&
      !SUPERSEDED_DEFAULT.test(voice.name),
  );
  if (localUs) return localUs;
  return (
    source.find((voice) => voice.lang.toLowerCase().startsWith("en-us") && !SUPERSEDED_DEFAULT.test(voice.name)) ??
    source.find((voice) => !SUPERSEDED_DEFAULT.test(voice.name)) ??
    source.find((voice) => voice.default) ??
    source[0]
  );
}

export function resolveVoice<T extends SpeechVoiceLike>(voices: T[], voiceURI?: string): T | null {
  if (voiceURI) {
    const saved = voices.find((voice) => voice.voiceURI === voiceURI);
    if (saved && !SUPERSEDED_DEFAULT.test(saved.name) && !isNoveltyVoice(saved.name)) return saved;
  }
  return pickDefaultVoice(voices);
}

export function listEnglishVoices(): SpeechSynthesisVoice[] {
  if (!canSpeak() || !window.speechSynthesis) return [];
  return englishVoices(window.speechSynthesis.getVoices());
}

export function waitForVoices(timeoutMs = 2000): Promise<SpeechSynthesisVoice[]> {
  if (!canSpeak() || !window.speechSynthesis) return Promise.resolve([]);
  const synth = window.speechSynthesis;
  const current = synth.getVoices();
  if (current.length) return Promise.resolve(current);
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener("voiceschanged", finish);
      resolve(synth.getVoices());
    };
    synth.addEventListener("voiceschanged", finish);
    window.setTimeout(finish, timeoutMs);
  });
}

export function unlockAudio() {
  if (typeof window === "undefined") return;
  const extra = window as unknown as { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? extra.webkitAudioContext;
  if (!Ctor) return;
  audioCtx = audioCtx ?? new Ctor();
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
  if (heldAudio) {
    heldAudio.pause();
    heldAudio.removeAttribute("src");
    heldAudio.load();
  }
  heldAudio = null;
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  heldUtterance = null;
}

async function speakBrowser(text: string, options: SpeakOptions): Promise<SpeakResult> {
  if (!canSpeak() || !window.speechSynthesis) return { ok: false, voiceName: "" };
  const synth = window.speechSynthesis;
  const voices = await waitForVoices();
  const voice = resolveVoice(voices, options.voiceURI);
  synth.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = voice?.lang || "en-US";
  utter.volume = 1;
  utter.rate = clampVoiceRate(options.rate ?? DEFAULT_VOICE_RATE);
  utter.pitch = options.pitch ?? DEFAULT_VOICE_PITCH;
  if (voice) utter.voice = voice;
  const voiceName = voice?.name ?? "";
  return await new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (heldUtterance === utter) heldUtterance = null;
      resolve({ ok, voiceName });
    };
    utter.onend = () => finish(true);
    utter.onerror = () => finish(false);
    heldUtterance = utter;
    window.setTimeout(() => {
      if (synth.paused) synth.resume();
      synth.speak(utter);
      if (synth.paused) synth.resume();
    }, 80);
    window.setTimeout(() => {
      if (settled) return;
      if (!synth.speaking && !synth.pending) finish(false);
    }, 1500);
  });
}

async function playServerSpeech(text: string, ac: AbortController, options: SpeakOptions): Promise<SpeakResult> {
  const response = await fetch("/api/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      rate: options.rate ?? DEFAULT_VOICE_RATE,
      voice: options.grokVoice,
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
  const type = response.headers.get("content-type") || "audio/mpeg";
  const spokenId = response.headers.get("x-schedi-voice") || options.grokVoice || DEFAULT_VOICE_NAME;
  const voiceName = spokenId.charAt(0).toUpperCase() + spokenId.slice(1).toLowerCase();
  const bytes = await response.arrayBuffer();
  if (speakAbort !== ac || ac.signal.aborted) return { ok: false, voiceName: "" };
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  return await new Promise((resolve) => {
    const audio = new Audio(url);
    audio.volume = 1;
    heldAudio = audio;
    const finish = (ok: boolean) => {
      if (heldAudio === audio) heldAudio = null;
      URL.revokeObjectURL(url);
      resolve({ ok, voiceName: ok ? voiceName : "", source: ok ? "grok" : undefined });
    };
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    void audio.play().catch(() => finish(false));
  });
}

export async function speakText(text: string, options: SpeakOptions = {}): Promise<SpeakResult> {
  const spoken = text.trim();
  if (!spoken) return { ok: false, voiceName: "" };
  stopSpeaking();
  const ac = new AbortController();
  speakAbort = ac;
  unlockAudio();
  try {
    const server = await playServerSpeech(spoken, ac, options);
    if (server.ok) return server;
    if (speakAbort !== ac || ac.signal.aborted) return { ok: false, voiceName: "" };
    const browser = await speakBrowser(spoken, options);
    return { ...browser, source: browser.ok ? "device" : undefined, reason: server.reason };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, voiceName: "" };
    }
  }
  if (speakAbort !== ac || ac.signal.aborted) return { ok: false, voiceName: "" };
  const browser = await speakBrowser(spoken, options);
  return { ...browser, source: browser.ok ? "device" : undefined };
}
