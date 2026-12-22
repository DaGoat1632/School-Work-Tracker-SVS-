"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { IconMic } from "@/components/Icons";
import { isDueDateTimePast, PAST_DUE_VOICE_MESSAGE } from "@/lib/due";
import { detectTimeConflicts } from "@/lib/planning";
import { useStore } from "@/lib/store";
import {
  buildVoiceContext,
  interpretVoice,
  shouldSkipVoiceModel,
  taskByIdOrName,
  type VoiceIntent,
} from "@/lib/voice";

const SPEECH_PAUSE_MS = 2000;

type SpeechResult = {
  isFinal: boolean;
  length: number;
  [index: number]: { transcript: string };
};

type SpeechErrorEvent = {
  error?: string;
  message?: string;
};

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const NETWORK_REPLY =
  "Voice couldn't reach the speech service. Check your connection or VPN, or try Chrome or Safari. You can type instead.";

type VoiceUi = {
  open: () => void;
};

const VoiceUiContext = createContext<VoiceUi | null>(null);

export function useVoiceUi() {
  const value = useContext(VoiceUiContext);
  if (!value) throw new Error("useVoiceUi must be used inside VoiceUiProvider");
  return value;
}

function speechCtor(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null;
  const speech = window as Window & {
    SpeechRecognition?: new () => SpeechRec;
    webkitSpeechRecognition?: new () => SpeechRec;
  };
  return speech.SpeechRecognition ?? speech.webkitSpeechRecognition ?? null;
}

let heldUtterance: SpeechSynthesisUtterance | null = null;
let heldAudio: HTMLAudioElement | null = null;
let heldSource: AudioBufferSourceNode | null = null;
let speakAbort: AbortController | null = null;
let audioCtx: AudioContext | null = null;

function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function unlockAudio() {
  if (typeof window === "undefined") return;
  const extra = window as unknown as { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? extra.webkitAudioContext;
  if (!Ctor) return;
  audioCtx = audioCtx ?? new Ctor();
  if (audioCtx.state === "suspended") void audioCtx.resume();
}

function stopSpeaking() {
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

function pickEnglishVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  const voices = synth.getVoices();
  return (
    voices.find((voice) => voice.lang.toLowerCase().startsWith("en") && voice.default) ??
    voices.find((voice) => voice.lang.toLowerCase().startsWith("en")) ??
    voices[0] ??
    null
  );
}

function speakBrowser(text: string): Promise<boolean> {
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
    utter.rate = 1;
    const voice = pickEnglishVoice(synth);
    if (voice) utter.voice = voice;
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

async function speak(text: string): Promise<boolean> {
  const spoken = text.trim();
  if (!spoken) return false;
  stopSpeaking();
  const ac = new AbortController();
  speakAbort = ac;
  unlockAudio();
  const browser = await speakBrowser(spoken);
  if (browser) return true;
  if (speakAbort !== ac || ac.signal.aborted) return false;
  try {
    return await playServerSpeech(spoken, ac);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return false;
    return false;
  }
}

export function VoiceUiProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const value = {
    open: () => {
      unlockAudio();
      setOpen(true);
    },
  };
  return (
    <VoiceUiContext.Provider value={value}>
      {children}
      {open ? <VoicePanel onClose={() => setOpen(false)} /> : null}
    </VoiceUiContext.Provider>
  );
}

function VoicePanel({ onClose }: { onClose: () => void }) {
  const { state, addEvent, addTask, updateTask } = useStore();
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("Ask to add something, or ask about free time and due dates.");
  const [speaking, setSpeaking] = useState(false);
  const [voiceUnavailable, setVoiceUnavailable] = useState(false);
  const [supported, setSupported] = useState(true);
  const [speechDebug, setSpeechDebug] = useState("");
  const recRef = useRef<SpeechRec | null>(null);
  const speakingRef = useRef(false);
  const pendingSpeakRef = useRef<string | null>(null);
  const bufferRef = useRef("");
  const interimRef = useRef("");
  const pauseTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const listeningRef = useRef(false);
  const networkRetryRef = useRef(false);
  const typedRef = useRef<HTMLInputElement | null>(null);
  const awaitingPastDueRef = useRef(false);
  const handleTranscriptRef = useRef<(transcript: string) => Promise<void>>(async () => {});

  const playReply = useCallback(async (message: string) => {
    resetRecognition();
    pendingSpeakRef.current = message;
    setReply(message);
    speakingRef.current = true;
    setSpeaking(true);
    setVoiceUnavailable(false);
    const ok = await speak(message);
    speakingRef.current = false;
    setSpeaking(false);
    if (!ok) setVoiceUnavailable(true);
  }, []);

  const applyIntent = useCallback(
    (intent: VoiceIntent) => {
      let message = intent.reply;
      if (intent.kind === "add_event") {
        const titles = Object.fromEntries(state.tasks.map((task) => [task.id, task.title]));
        const hits = detectTimeConflicts(
          intent.event,
          state.events,
          state.studySessions,
          new Date(),
          titles,
        );
        addEvent(intent.event);
        if (hits[0]) {
          message = `${intent.reply} That overlaps ${hits[0].left.title === intent.event.title ? hits[0].right.title : hits[0].left.title}.`;
        }
      }
      if (intent.kind === "add_task") {
        const id = addTask(intent.task);
        if (!id) message = PAST_DUE_VOICE_MESSAGE;
      }
      if (intent.kind === "set_due") {
        const task = taskByIdOrName(state, intent.taskId);
        if (!task) message = "I couldn't find that assignment to change the due date.";
        else if (isDueDateTimePast(intent.dueAt)) message = PAST_DUE_VOICE_MESSAGE;
        else updateTask(task.id, { dueAt: intent.dueAt });
      }
      awaitingPastDueRef.current = intent.kind === "answer" && Boolean(intent.offerPastDue);
      void playReply(message);
    },
    [addEvent, addTask, updateTask, playReply, state],
  );

  const handleTranscript = useCallback(
    async (transcript: string) => {
      const text = transcript.trim();
      if (!text) return;
      setHeard(text);
      setBusy(true);
      const local = interpretVoice(text, state, new Date(), {
        awaitingPastDue: awaitingPastDueRef.current,
      });
      try {
        if (local.kind === "clarify" && shouldSkipVoiceModel(local, text)) {
          applyIntent(local);
        } else if (local.kind === "clarify") {
          const response = await fetch("/api/voice", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              transcript: text,
              context: buildVoiceContext(state),
              fallback: local,
            }),
          });
          const payload = (await response.json()) as { intent?: VoiceIntent };
          applyIntent(payload.intent ?? local);
        } else {
          applyIntent(local);
        }
      } catch {
        applyIntent(local);
      } finally {
        setBusy(false);
      }
    },
    [applyIntent, state],
  );

  handleTranscriptRef.current = handleTranscript;

  function clearPauseTimer() {
    if (pauseTimerRef.current != null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
  }

  function clearRetryTimer() {
    if (retryTimerRef.current != null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }

  function killRecognition(rec: SpeechRec | null) {
    if (!rec) return;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      rec.stop();
    } catch {
      // Already stopped.
    }
  }

  function resetRecognition() {
    clearPauseTimer();
    clearRetryTimer();
    listeningRef.current = false;
    setListening(false);
    const rec = recRef.current;
    recRef.current = null;
    killRecognition(rec);
  }

  function finishUtterance() {
    clearPauseTimer();
    const text = `${bufferRef.current} ${interimRef.current}`.trim();
    bufferRef.current = "";
    interimRef.current = "";
    listeningRef.current = false;
    setListening(false);
    const rec = recRef.current;
    let finished = false;
    const go = () => {
      if (finished) return;
      finished = true;
      recRef.current = null;
      if (text) void handleTranscriptRef.current(text);
    };
    if (!rec) {
      go();
      return;
    }
    rec.onend = () => window.setTimeout(go, 250);
    rec.onerror = () => window.setTimeout(go, 250);
    try {
      rec.stop();
    } catch {
      go();
    }
    window.setTimeout(go, 800);
  }

  function waitForSentenceEnd() {
    clearPauseTimer();
    pauseTimerRef.current = window.setTimeout(finishUtterance, SPEECH_PAUSE_MS);
    setReply("Waiting until you finish…");
  }

  function startListening(isRetry = false) {
    if (speakingRef.current) return;
    const Ctor = speechCtor();
    if (!Ctor) {
      setSupported(false);
      return;
    }
    clearPauseTimer();
    clearRetryTimer();
    bufferRef.current = "";
    interimRef.current = "";
    killRecognition(recRef.current);
    recRef.current = null;
    if (!isRetry) {
      networkRetryRef.current = false;
      setSpeechDebug("");
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    unlockAudio();
    rec.onresult = (event) => {
      if (speakingRef.current) return;
      let interim = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const piece = result[0]?.transcript ?? "";
        if (result.isFinal) bufferRef.current = `${bufferRef.current} ${piece}`.trim();
        else interim += piece;
      }
      interimRef.current = interim;
      const shown = `${bufferRef.current} ${interim}`.trim();
      if (shown) setHeard(shown);
      waitForSentenceEnd();
    };
    rec.onerror = (event) => {
      const code = event?.error || "unknown";
      const message = event?.message || "";
      console.error("SpeechRecognition error", { error: code, message, event });
      setSpeechDebug(message ? `${code}: ${message}` : code);
      if (code === "aborted") return;
      if (code === "no-speech") {
        if (listeningRef.current && recRef.current === rec) {
          try {
            rec.start();
          } catch {
            waitForSentenceEnd();
          }
        }
        return;
      }
      if (code === "network" && !networkRetryRef.current) {
        networkRetryRef.current = true;
        listeningRef.current = false;
        setListening(false);
        if (recRef.current === rec) recRef.current = null;
        killRecognition(rec);
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          startListening(true);
        }, 1000);
        return;
      }
      listeningRef.current = false;
      setListening(false);
      if (recRef.current === rec) recRef.current = null;
      killRecognition(rec);
      if (code === "network") {
        setReply(NETWORK_REPLY);
        window.setTimeout(() => typedRef.current?.focus(), 0);
      } else if (code === "audio-capture" || code === "not-allowed") {
        setVoiceUnavailable(true);
        setReply("Voice unavailable");
      } else {
        setReply("I couldn't hear that. Try again, or type it.");
      }
    };
    rec.onend = () => {
      if (speakingRef.current || !listeningRef.current || recRef.current !== rec) return;
      try {
        rec.start();
      } catch {
        waitForSentenceEnd();
      }
    };
    recRef.current = rec;
    listeningRef.current = true;
    setListening(true);
    setHeard("");
    setReply("Listening… pause when you're done.");
    rec.start();
  }

  function stopListening() {
    finishUtterance();
  }

  function haltSpeech() {
    stopSpeaking();
    speakingRef.current = false;
    setSpeaking(false);
  }

  function closePanel() {
    resetRecognition();
    stopSpeaking();
    setSpeaking(false);
    setSpeechDebug("");
    onClose();
  }

  useEffect(() => {
    setSupported(Boolean(speechCtor()));
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.getVoices();
    const onVoices = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener("voiceschanged", onVoices);
    return () => {
      resetRecognition();
      window.speechSynthesis.removeEventListener("voiceschanged", onVoices);
      window.speechSynthesis.cancel();
    };
  }, []);

  return (
    <div className="hw-remove-overlay">
      <div className="hw-remove-overlay-bg" aria-hidden onClick={closePanel} />
      <div className="voice-modal" role="dialog" aria-labelledby="voice-title">
        <p id="voice-title" className="hw-remove-title">
          Talk to Schedi
        </p>
        <p className="text-sm text-[var(--ink-soft)]">
          Add events, change a due date, or ask what’s due this week.
        </p>

        <button
          type="button"
          className={`voice-listen ${listening ? "on" : ""}`}
          onClick={() => (listening ? stopListening() : startListening())}
          disabled={!supported || busy || speaking}
        >
          <IconMic />
          {listening ? "Stop" : speaking ? "Speaking…" : supported ? "Tap to speak" : "Voice not supported here"}
        </button>

        <form
          className="voice-type"
          onSubmit={(event) => {
            event.preventDefault();
            const next = typed.trim();
            setTyped("");
            unlockAudio();
            void handleTranscript(next);
          }}
        >
          <input
            ref={typedRef}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="Or type it"
            aria-label="Ask Schedi"
          />
          <button type="submit" className="btn work" disabled={busy || !typed.trim()}>
            Ask
          </button>
        </form>

        {heard ? <p className="voice-heard">{listening ? "Hearing: " : "You: "}{heard}</p> : null}
        <p className="voice-reply">{busy ? "Thinking…" : reply}</p>
        {speechDebug ? (
          <p className="text-xs text-[var(--ink-soft)]">{speechDebug}</p>
        ) : null}
        {voiceUnavailable || !canSpeak() ? <p className="voice-heard">Voice unavailable</p> : null}

        <div className="voice-type">
          <button
            type="button"
            className="btn work"
            disabled={speaking || (!pendingSpeakRef.current && !reply)}
            onClick={() => {
              const text = pendingSpeakRef.current || reply;
              void playReply(text);
            }}
          >
            {speaking ? "Speaking…" : "Hear that"}
          </button>
          <button type="button" className="hw-keep" onClick={closePanel}>
            Close
          </button>
        </div>
        <button type="button" className="hw-keep voice-stop" onClick={haltSpeech}>
          Stop speaking
        </button>
      </div>
    </div>
  );
}
