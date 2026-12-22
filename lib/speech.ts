export const DEFAULT_VOICE_RATE = 1;
export const DEFAULT_VOICE_PITCH = 1.1;
export const VOICE_RATE_MIN = 0.7;
export const VOICE_RATE_MAX = 1.4;
export const VOICE_PREVIEW_LINE = "You've got your lab report due tonight. Want to start it at 6?";

export const PREFERRED_VOICE_NAMES = [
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

export function pickDefaultVoice<T extends SpeechVoiceLike>(voices: T[]): T | null {
  const english = englishVoices(voices);
  const pool = english.length ? english : voices;
  if (!pool.length) return null;
  for (const name of PREFERRED_VOICE_NAMES) {
    const hit = pool.find((voice) => voice.name === name || voice.name.startsWith(name));
    if (hit) return hit;
  }
  const localUs = pool.find(
    (voice) => voice.lang.toLowerCase().startsWith("en-us") && voice.localService !== false,
  );
  if (localUs) return localUs;
  return (
    pool.find((voice) => voice.lang.toLowerCase().startsWith("en-us")) ??
    pool.find((voice) => voice.default) ??
    pool[0]
  );
}

export function resolveVoice<T extends SpeechVoiceLike>(voices: T[], voiceURI?: string): T | null {
  if (voiceURI) {
    const saved = voices.find((voice) => voice.voiceURI === voiceURI);
    if (saved) return saved;
  }
  return pickDefaultVoice(voices);
}

export function listEnglishVoices(): SpeechSynthesisVoice[] {
  if (!canSpeak() || !window.speechSynthesis) return [];
  return englishVoices(window.speechSynthesis.getVoices());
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

function speakBrowser(text: string, options: SpeakOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!canSpeak() || !window.speechSynthesis) {
      resolve(false);
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.volume = 1;
    utter.rate = clampVoiceRate(options.rate ?? DEFAULT_VOICE_RATE);
    utter.pitch = options.pitch ?? DEFAULT_VOICE_PITCH;
    const voice = resolveVoice(synth.getVoices(), options.voiceURI);
    if (voice) {
      utter.voice = voice;
      if (voice.lang) utter.lang = voice.lang;
    }
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (heldUtterance === utter) heldUtterance = null;
      resolve(ok);
    };
    utter.onend = () => finish(true);
    utter.onerror = () => finish(false);
    heldUtterance = utter;
    window.setTimeout(() => {
      if (synth.paused) synth.resume();
      synth.speak(utter);
      if (synth.paused) synth.resume();
    }, 60);
    window.setTimeout(() => {
      if (settled) return;
      if (!synth.speaking && !synth.pending) finish(false);
    }, 800);
  });
}

async function playServerSpeech(text: string, ac: AbortController): Promise<boolean> {
  const response = await fetch("/api/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
    signal: ac.signal,
  });
  if (!response.ok) return false;
  const bytes = await response.arrayBuffer();
  if (speakAbort !== ac || ac.signal.aborted) return false;
  if (audioCtx) {
    if (audioCtx.state === "suspended") await audioCtx.resume();
    if (speakAbort !== ac || ac.signal.aborted) return false;
    const decoded = await audioCtx.decodeAudioData(bytes.slice(0));
    if (speakAbort !== ac || ac.signal.aborted) return false;
    return await new Promise((resolve) => {
      const source = audioCtx!.createBufferSource();
      source.buffer = decoded;
      source.connect(audioCtx!.destination);
      heldSource = source;
      source.onended = () => {
        if (heldSource === source) heldSource = null;
        resolve(true);
      };
      source.start();
    });
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  heldAudio = new Audio(url);
  heldAudio.volume = 1;
  await heldAudio.play();
  return true;
}

export async function speakText(text: string, options: SpeakOptions = {}): Promise<boolean> {
  const spoken = text.trim();
  if (!spoken) return false;
  stopSpeaking();
  const ac = new AbortController();
  speakAbort = ac;
  unlockAudio();
  const browser = await speakBrowser(spoken, options);
  if (browser) return true;
  if (speakAbort !== ac || ac.signal.aborted) return false;
  try {
    return await playServerSpeech(spoken, ac);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return false;
    return false;
  }
}
