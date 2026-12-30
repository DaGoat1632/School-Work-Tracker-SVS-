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
import { OFFLINE_LEO_MESSAGE } from "@/lib/persist";
import { canSpeak, speakText, stopSpeaking, unlockAudio } from "@/lib/speech";
import { withSuggestedProjectSteps } from "@/lib/projectSteps";
import { useStore } from "@/lib/store";
import type { EventCategory } from "@/lib/types";
import {
  buildVoiceContext,
  interpretVoice,
  shouldSkipVoiceModel,
  taskByIdOrName,
  type VoiceIntent,
  type VoiceTaskDraft,
} from "@/lib/voice";
import {
  MIC_OFF_MESSAGE,
  VOICE_UNSUPPORTED_MESSAGE,
  beginVoiceSave,
  isMicPermissionCode,
  micErrorMessage,
  pendingFromIntent,
  voiceConfirmChoice,
  voiceHeardSummary,
  type VoicePending,
} from "@/lib/voiceConfirm";
import { parseDueDate, toWallDateTime } from "@/lib/wallClock";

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
  const [pending, setPending] = useState<VoicePending | null>(null);
  const [editing, setEditing] = useState(false);
  const [micIssue, setMicIssue] = useState<"blocked" | "missing" | "unsupported" | null>(null);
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
  const savingRef = useRef(false);
  const pendingRef = useRef<VoicePending | null>(null);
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
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      speakingRef.current = false;
      setSpeaking(false);
      setVoiceUnavailable(true);
      setReply(`${message} ${OFFLINE_LEO_MESSAGE}`);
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

  const showPending = useCallback(
    (next: VoicePending) => {
      pendingRef.current = next;
      setPending(next);
      setEditing(false);
      void playReply(voiceHeardSummary(next).speak);
    },
    [playReply],
  );

  const clearPending = useCallback(() => {
    pendingRef.current = null;
    setPending(null);
    setEditing(false);
    savingRef.current = false;
  }, []);

  const commitPending = useCallback(() => {
    const draft = pendingRef.current;
    if (!draft || !beginVoiceSave(savingRef)) return;
    pendingRef.current = null;
    setPending(null);
    setEditing(false);

    if (draft.kind === "add_event") {
      if (!eventEndIsAfterStart(draft.event.startTime, draft.event.endTime)) {
        savingRef.current = false;
        void playReply(END_AFTER_START_VOICE_MESSAGE);
        return;
      }
      const titles = Object.fromEntries(state.tasks.map((task) => [task.id, task.title]));
      const hits = activityTimeConflicts(
        detectTimeConflicts(draft.event, state.events, state.studySessions, new Date(), titles),
      );
      addEvent(draft.event);
      savingRef.current = false;
      const extra = hits[0]
        ? ` That overlaps ${hits[0].left.title === draft.event.title ? hits[0].right.title : hits[0].left.title}.`
        : "";
      void playReply(`Saved ${draft.event.title}.${extra}`);
      return;
    }

    if (draft.kind === "add_task") {
      const existing = findDuplicateTask(state.tasks, draft.task);
      if (existing) {
        savingRef.current = false;
        setDuplicate({ existingId: existing.id, task: draft.task });
        void playReply(duplicateTaskMessage(existing));
        return;
      }
      const id = addTask(withSuggestedProjectSteps(draft.task));
      savingRef.current = false;
      void playReply(id ? `Saved ${draft.task.title}.` : PAST_DUE_VOICE_MESSAGE);
      return;
    }

    const task = taskByIdOrName(state, draft.taskId);
    if (!task) {
      savingRef.current = false;
      void playReply("I couldn't find that assignment to change the due date.");
      return;
    }
    if (isDueDateTimePast(draft.dueAt)) {
      savingRef.current = false;
      void playReply(PAST_DUE_VOICE_MESSAGE);
      return;
    }
    updateTask(task.id, { dueAt: draft.dueAt });
    savingRef.current = false;
    void playReply(`Saved ${task.title}. It's now due ${voiceHeardSummary(draft).date} ${voiceHeardSummary(draft).time}.`);
  }, [addEvent, addTask, playReply, state, updateTask]);

  const applyIntent = useCallback(
    (intent: VoiceIntent) => {
      const next = pendingFromIntent(intent, state);
      if (next) {
        showPending(next);
        return;
      }
      awaitingPastDueRef.current = intent.kind === "answer" && Boolean(intent.offerPastDue);
      void playReply(intent.reply);
    },
    [playReply, showPending, state],
  );

  const handleTranscript = useCallback(
    async (transcript: string) => {
      const text = transcript.trim();
      if (!text) return;
      setHeard(text);
      if (pendingRef.current) {
        const choice = voiceConfirmChoice(text);
        if (choice === "save") {
          commitPending();
          return;
        }
        if (choice === "cancel") {
          clearPending();
          void playReply("Canceled.");
          return;
        }
        if (choice === "edit") {
          setEditing(true);
          void playReply("Edit the details, then tap Save.");
          return;
        }
        void playReply("Say yes to save, or tap Save, Edit, or Cancel.");
        return;
      }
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
    [applyIntent, clearPending, commitPending, playReply, state],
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
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setReply(OFFLINE_LEO_MESSAGE);
      window.setTimeout(() => typedRef.current?.focus(), 0);
      return;
    }
    const Ctor = speechCtor();
    if (!Ctor) {
      setSupported(false);
      setMicIssue("unsupported");
      setReply(VOICE_UNSUPPORTED_MESSAGE);
      window.setTimeout(() => typedRef.current?.focus(), 0);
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
      if (!isMicPermissionCode(code)) {
        setSpeechDebug(message ? `${code}: ${message}` : code);
      }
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
      } else if (isMicPermissionCode(code)) {
        setSpeechDebug("");
        setMicIssue(code === "audio-capture" ? "missing" : "blocked");
        setReply(micErrorMessage(code) ?? MIC_OFF_MESSAGE);
        window.setTimeout(() => typedRef.current?.focus(), 0);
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
    setMicIssue(null);
    setReply("Listening… pause when you're done.");
    try {
      rec.start();
    } catch {
      listeningRef.current = false;
      setListening(false);
      recRef.current = null;
      killRecognition(rec);
      setMicIssue("blocked");
      setSpeechDebug("");
      setReply(MIC_OFF_MESSAGE);
      window.setTimeout(() => typedRef.current?.focus(), 0);
    }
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
    clearPending();
    onClose();
  }

  useEffect(() => {
    const ok = Boolean(speechCtor());
    setSupported(ok);
    if (!ok) {
      setMicIssue("unsupported");
      setReply(VOICE_UNSUPPORTED_MESSAGE);
      window.setTimeout(() => typedRef.current?.focus(), 0);
    }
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
        {micIssue === "blocked" || micIssue === "missing" ? (
          <button type="button" className="btn work" onClick={() => startListening()}>
            Try again
          </button>
        ) : null}
        {speechDebug ? (
          <p className="text-xs text-[var(--ink-soft)]">{speechDebug}</p>
        ) : null}
        {pending ? (
          <VoiceConfirmCard
            pending={pending}
            editing={editing}
            onChange={(next) => {
              pendingRef.current = next;
              setPending(next);
            }}
            onSave={commitPending}
            onEdit={() => setEditing(true)}
            onCancel={() => {
              clearPending();
              void playReply("Canceled.");
            }}
          />
        ) : null}
        {voicePrefs.voiceMuted ? <p className="voice-heard">Voice is muted</p> : null}
        {!voicePrefs.voiceMuted && spokenVoice ? (
          <p className="voice-heard">Speaking as {spokenVoice}</p>
        ) : null}
        {!voicePrefs.voiceMuted && !micIssue && (voiceUnavailable || !canSpeak()) ? (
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
                void playReply(id ? `Saved ${draft.title}.` : PAST_DUE_VOICE_MESSAGE);
              }}
            />
          );
        })()}
    </div>
  );
}

function VoiceConfirmCard({
  pending,
  editing,
  onChange,
  onSave,
  onEdit,
  onCancel,
}: {
  pending: VoicePending;
  editing: boolean;
  onChange: (next: VoicePending) => void;
  onSave: () => void;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const summary = voiceHeardSummary(pending);
  return (
    <div className="voice-confirm" data-voice-confirm="true">
      {editing ? (
        <VoiceConfirmFields pending={pending} onChange={onChange} />
      ) : (
        <dl className="voice-confirm-list">
          <div>
            <dt>Name</dt>
            <dd>{summary.name}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{summary.type}</dd>
          </div>
          <div>
            <dt>Date</dt>
            <dd>{summary.date}</dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>{summary.time}</dd>
          </div>
          <div>
            <dt>Minutes</dt>
            <dd>{summary.minutes}</dd>
          </div>
        </dl>
      )}
      <div className="hw-remove-actions three">
        <button type="button" className="btn work" onClick={onSave}>
          Save
        </button>
        <button type="button" className="hw-keep" onClick={onEdit}>
          Edit
        </button>
        <button type="button" className="hw-keep" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function VoiceConfirmFields({
  pending,
  onChange,
}: {
  pending: VoicePending;
  onChange: (next: VoicePending) => void;
}) {
  if (pending.kind === "add_event") {
    return (
      <div className="voice-confirm-list">
        <label className="field">
          Name
          <input
            value={pending.event.title}
            onChange={(event) =>
              onChange({ ...pending, event: { ...pending.event, title: event.target.value } })
            }
          />
        </label>
        <label className="field">
          Type
          <input
            value={pending.event.category}
            onChange={(event) =>
              onChange({
                ...pending,
                event: { ...pending.event, category: event.target.value as EventCategory },
              })
            }
          />
        </label>
        <label className="field">
          Date
          <input
            value={pending.event.specificDate ?? pending.event.daysOfWeek.join(",")}
            onChange={(event) =>
              onChange({
                ...pending,
                event: { ...pending.event, specificDate: event.target.value || undefined },
              })
            }
          />
        </label>
        <label className="field">
          Time
          <input
            value={`${pending.event.startTime} – ${pending.event.endTime}`}
            onChange={(event) => {
              const [start, end] = event.target.value.split("–").map((part) => part.trim());
              if (!start || !end) return;
              onChange({ ...pending, event: { ...pending.event, startTime: start, endTime: end } });
            }}
          />
        </label>
        <label className="field">
          Minutes
          <input
            type="number"
            value={Math.max(
              0,
              minutesFromEvent(pending.event.startTime, pending.event.endTime),
            )}
            readOnly
          />
        </label>
      </div>
    );
  }
  const dueAt = pending.kind === "add_task" ? pending.task.dueAt : pending.dueAt;
  const due = parseDueDate(dueAt);
  const dateValue = `${due.getFullYear()}-${pad2(due.getMonth() + 1)}-${pad2(due.getDate())}`;
  const timeValue = `${pad2(due.getHours())}:${pad2(due.getMinutes())}`;
  const name = pending.kind === "add_task" ? pending.task.title : pending.title;
  const type = pending.kind === "add_task" ? pending.task.type : pending.type;
  const minutes = pending.kind === "add_task" ? pending.task.estimatedMinutes : pending.estimatedMinutes;

  function setDue(date: string, time: string) {
    const iso = toWallDateTime(`${date}T${time}`);
    if (pending.kind === "add_task") {
      onChange({ ...pending, task: { ...pending.task, dueAt: iso } });
    } else if (pending.kind === "set_due") {
      onChange({ ...pending, dueAt: iso });
    }
  }

  return (
    <div className="voice-confirm-list">
      <label className="field">
        Name
        <input
          value={name}
          onChange={(event) => {
            if (pending.kind === "add_task") {
              onChange({ ...pending, task: { ...pending.task, title: event.target.value } });
            } else if (pending.kind === "set_due") {
              onChange({ ...pending, title: event.target.value });
            }
          }}
        />
      </label>
      <label className="field">
        Type
        <input
          value={type}
          onChange={(event) => {
            if (pending.kind === "add_task") {
              onChange({
                ...pending,
                task: { ...pending.task, type: event.target.value as VoiceTaskDraft["type"] },
              });
            } else if (pending.kind === "set_due") {
              onChange({ ...pending, type: event.target.value });
            }
          }}
        />
      </label>
      <label className="field">
        Date
        <input type="date" value={dateValue} onChange={(event) => setDue(event.target.value, timeValue)} />
      </label>
      <label className="field">
        Time
        <input type="time" value={timeValue} onChange={(event) => setDue(dateValue, event.target.value)} />
      </label>
      <label className="field">
        Minutes
        <input
          type="number"
          min={10}
          value={minutes}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (pending.kind === "add_task") {
              onChange({ ...pending, task: { ...pending.task, estimatedMinutes: value } });
            } else if (pending.kind === "set_due") {
              onChange({ ...pending, estimatedMinutes: value });
            }
          }}
        />
      </label>
    </div>
  );
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function minutesFromEvent(start: string, end: string): number {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}
