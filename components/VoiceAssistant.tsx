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
import { useRouter } from "next/navigation";
import { DuplicateTaskModal } from "@/components/DuplicateTaskModal";
import { IconMic } from "@/components/Icons";
import { isDueDateTimePast, PAST_DUE_VOICE_MESSAGE } from "@/lib/due";
import { END_AFTER_START_VOICE_MESSAGE, eventEndIsAfterStart } from "@/lib/eventTimes";
import { duplicateTaskMessage, findDuplicateTask } from "@/lib/duplicateTask";
import { activityTimeConflicts } from "@/lib/displaceStudy";
import { detectTimeConflicts } from "@/lib/planning";
import { canSpeak, speakText, stopSpeaking, unlockAudio } from "@/lib/speech";
import { withSuggestedProjectSteps } from "@/lib/projectSteps";
import { useStore } from "@/lib/store";
import {
  buildVoiceContext,
  interpretVoice,
  shouldSkipVoiceModel,
  taskByIdOrName,
  type VoiceIntent,
  type VoiceTaskDraft,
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

export function VoiceUiProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    unlockAudio();
  }, []);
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
  const router = useRouter();
  const { state, addEvent, addTask, updateTask, updatePreferences } = useStore();
  const [duplicate, setDuplicate] = useState<{ existingId: string; task: VoiceTaskDraft } | null>(null);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("Ask to add something, or ask about free time and due dates.");
  const [speaking, setSpeaking] = useState(false);
  const [voiceUnavailable, setVoiceUnavailable] = useState(false);
  const [spokenVoice, setSpokenVoice] = useState("");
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

  const voicePrefs = state.preferences;
  const playReply = useCallback(async (message: string) => {
    resetRecognition();
    pendingSpeakRef.current = message;
    setReply(message);
    if (voicePrefs.voiceMuted) {
      speakingRef.current = false;
      setSpeaking(false);
      setVoiceUnavailable(false);
      return;
    }
    speakingRef.current = true;
    setSpeaking(true);
    setVoiceUnavailable(false);
    const result = await speakText(message, {
      rate: voicePrefs.voiceRate,
    });
    speakingRef.current = false;
    setSpeaking(false);
    setSpokenVoice(result.voiceName);
    if (!result.ok) setVoiceUnavailable(true);
  }, [voicePrefs.voiceMuted, voicePrefs.voiceRate]);

  const applyIntent = useCallback(
    (intent: VoiceIntent) => {
      let message = intent.reply;
      if (intent.kind === "add_event") {
        if (!eventEndIsAfterStart(intent.event.startTime, intent.event.endTime)) {
          message = END_AFTER_START_VOICE_MESSAGE;
        } else {
          const titles = Object.fromEntries(state.tasks.map((task) => [task.id, task.title]));
          const hits = activityTimeConflicts(
            detectTimeConflicts(
              intent.event,
              state.events,
              state.studySessions,
              new Date(),
              titles,
            ),
          );
          addEvent(intent.event);
          if (hits[0]) {
            message = `${intent.reply} That overlaps ${hits[0].left.title === intent.event.title ? hits[0].right.title : hits[0].left.title}.`;
          }
        }
      }
      if (intent.kind === "duplicate_task") {
        const existing = state.tasks.find((task) => task.id === intent.existingId);
        if (existing) setDuplicate({ existingId: existing.id, task: intent.task });
      }
      if (intent.kind === "add_task") {
        const existing = findDuplicateTask(state.tasks, intent.task);
        if (existing) {
          setDuplicate({ existingId: existing.id, task: intent.task });
          message = duplicateTaskMessage(existing);
        } else {
          const id = addTask(withSuggestedProjectSteps(intent.task));
          if (!id) message = PAST_DUE_VOICE_MESSAGE;
        }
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
    return () => {
      resetRecognition();
      stopSpeaking();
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
        {voicePrefs.voiceMuted ? <p className="voice-heard">Voice is muted</p> : null}
        {!voicePrefs.voiceMuted && spokenVoice ? (
          <p className="voice-heard">Speaking as {spokenVoice}</p>
        ) : null}
        {!voicePrefs.voiceMuted && (voiceUnavailable || !canSpeak()) ? (
          <p className="voice-heard">Voice unavailable</p>
        ) : null}

        <div className="voice-type">
          <button
            type="button"
            className="btn work"
            disabled={speaking || voicePrefs.voiceMuted || (!pendingSpeakRef.current && !reply)}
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
        <div className="voice-type">
          <button type="button" className="hw-keep voice-stop" onClick={haltSpeech}>
            Stop speaking
          </button>
          <button
            type="button"
            className="hw-keep"
            onClick={() => {
              if (!voicePrefs.voiceMuted) haltSpeech();
              updatePreferences({ voiceMuted: !voicePrefs.voiceMuted });
            }}
          >
            {voicePrefs.voiceMuted ? "Unmute" : "Mute"}
          </button>
        </div>
      </div>
      {duplicate &&
        (() => {
          const existing = state.tasks.find((task) => task.id === duplicate.existingId);
          if (!existing) return null;
          return (
            <DuplicateTaskModal
              existing={existing}
              onCancel={() => setDuplicate(null)}
              onView={() => {
                setDuplicate(null);
                onClose();
                router.push(`/homework/${existing.id}`);
              }}
              onAddAnyway={() => {
                const draft = duplicate.task;
                setDuplicate(null);
                const id = addTask(withSuggestedProjectSteps(draft));
                void playReply(id ? `Added ${draft.title}.` : PAST_DUE_VOICE_MESSAGE);
              }}
            />
          );
        })()}
    </div>
  );
}
