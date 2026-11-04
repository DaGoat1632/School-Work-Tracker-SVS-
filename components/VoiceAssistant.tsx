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
import { detectTimeConflicts } from "@/lib/planning";
import { useStore } from "@/lib/store";
import {
  buildVoiceContext,
  interpretVoice,
  taskByIdOrName,
  type VoiceIntent,
} from "@/lib/voice";

const SPEECH_PAUSE_MS = 1800;

type SpeechResult = {
  isFinal: boolean;
  length: number;
  [index: number]: { transcript: string };
};

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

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
let audioCtx: AudioContext | null = null;

function canSpeak() {
  return typeof window !== "undefined";
}

function unlockAudio() {
  if (typeof window === "undefined") return;
  const extra = window as unknown as { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? extra.webkitAudioContext;
  if (!Ctor) return;
  audioCtx = audioCtx ?? new Ctor();
  if (audioCtx.state === "suspended") void audioCtx.resume();
}

function speakBrowser(text: string) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const synth = window.speechSynthesis;
  if (synth.paused) synth.resume();
  heldUtterance = new SpeechSynthesisUtterance(text);
  heldUtterance.lang = "en-US";
  heldUtterance.volume = 1;
  heldUtterance.rate = 1;
  synth.speak(heldUtterance);
  if (synth.paused) synth.resume();
}

async function speak(text: string) {
  console.log("Pratham debug", text);
  const spoken = text.trim();
  if (!spoken) return;
  unlockAudio();
  try {
    const response = await fetch("/api/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: spoken }),
    });
    if (response.ok) {
      console.log("Pratham debug response ok");
      const bytes = await response.arrayBuffer();
      if (audioCtx) {
        if (audioCtx.state === "suspended") await audioCtx.resume();
        const decoded = await audioCtx.decodeAudioData(bytes.slice(0));
        const source = audioCtx.createBufferSource();
        source.buffer = decoded;
        source.connect(audioCtx.destination);
        source.start();
        return;
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
      heldAudio?.pause();
      heldAudio = new Audio(url);
      heldAudio.volume = 1;
      await heldAudio.play();
      return;
    }
  } catch {
    // Fall through to the browser voice.
  }
  //speakBrowser(spoken);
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
  const recRef = useRef<SpeechRec | null>(null);
  const pendingSpeakRef = useRef<string | null>(null);
  const bufferRef = useRef("");
  const interimRef = useRef("");
  const pauseTimerRef = useRef<number | null>(null);
  const listeningRef = useRef(false);
  const handleTranscriptRef = useRef<(transcript: string) => Promise<void>>(async () => {});
  const supported = Boolean(speechCtor());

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
      if (intent.kind === "add_task") addTask(intent.task);
      if (intent.kind === "set_due") {
        const task = taskByIdOrName(state, intent.taskId);
        if (task) updateTask(task.id, { dueAt: intent.dueAt });
        else message = "I couldn't find that assignment to change the due date.";
      }
      setReply(message);
      pendingSpeakRef.current = message;
      setSpeaking(true);
      void speak(message);
    },
    [addEvent, addTask, updateTask, state],
  );

  const handleTranscript = useCallback(
    async (transcript: string) => {
      const text = transcript.trim();
      if (!text) return;
      setHeard(text);
      setBusy(true);
      const local = interpretVoice(text, state);
      try {
        if (local.kind === "clarify") {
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

  function startListening() {
    const Ctor = speechCtor();
    if (!Ctor) return;
    clearPauseTimer();
    bufferRef.current = "";
    interimRef.current = "";
    recRef.current?.stop();
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    unlockAudio();
    rec.onresult = (event) => {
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
    rec.onerror = () => {
      listeningRef.current = false;
      setListening(false);
    };
    rec.onend = () => {
      if (!listeningRef.current) return;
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

  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.getVoices();
    const onVoices = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener("voiceschanged", onVoices);
    return () => {
      listeningRef.current = false;
      clearPauseTimer();
      recRef.current?.stop();
      window.speechSynthesis.removeEventListener("voiceschanged", onVoices);
      window.speechSynthesis.cancel();
    };
  }, []);

  return (
    <div className="hw-remove-overlay">
      <div className="hw-remove-overlay-bg" aria-hidden onClick={onClose} />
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
          onClick={listening ? stopListening : startListening}
          disabled={!supported || busy}
        >
          <IconMic />
          {listening ? "Stop" : supported ? "Tap to speak" : "Voice not supported here"}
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
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="Or type it"
            aria-label="Ask Schedi"
          />
          <button type="submit" className="btn work" disabled={busy || !typed.trim()}>
            Ask
          </button>
        </form>

        {heard ? <p className="voice-heard">You: {heard}</p> : null}
        <p className="voice-reply">{busy ? "Thinking…" : reply}</p>
        {!canSpeak() ? (
          <p className="voice-heard">This browser cannot speak replies. Try Chrome or Safari on this computer.</p>
        ) : null}

        <div className="voice-type">
          <button
            type="button"
            className="btn work"
            disabled={!pendingSpeakRef.current && !reply}
            onClick={() => {
              const text = pendingSpeakRef.current || reply;
              setSpeaking(true);
              unlockAudio();
              void speak(text);
            }}
          >
            {speaking ? "Speaking…" : "Hear that"}
          </button>
          <button type="button" className="hw-keep" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
