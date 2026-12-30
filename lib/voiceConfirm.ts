import { formatClock } from "./format";
import { formatDayLabel, formatWeekdayLong, minutesFromMidnight } from "./time";
import type { AppState } from "./types";
import type { VoiceEventDraft, VoiceIntent, VoiceTaskDraft } from "./voice";

export const MIC_OFF_MESSAGE =
  "Microphone is off. Allow it in your browser's site settings, or type below.";
export const NO_MIC_MESSAGE = "No microphone found. Plug one in, or type below.";
export const VOICE_UNSUPPORTED_MESSAGE = "This browser can't use the microphone. Type below.";

export type VoicePending =
  | { kind: "add_task"; task: VoiceTaskDraft }
  | { kind: "add_event"; event: VoiceEventDraft }
  | {
      kind: "set_due";
      taskId: string;
      title: string;
      type: string;
      dueAt: string;
      estimatedMinutes: number;
    };

export type VoiceHeardSummary = {
  name: string;
  type: string;
  date: string;
  time: string;
  minutes: string;
  speak: string;
};

export function pendingFromIntent(intent: VoiceIntent, state: AppState): VoicePending | null {
  if (intent.kind === "add_task" || intent.kind === "duplicate_task") {
    return { kind: "add_task", task: intent.task };
  }
  if (intent.kind === "add_event") {
    return { kind: "add_event", event: intent.event };
  }
  if (intent.kind === "set_due") {
    const task = state.tasks.find((item) => item.id === intent.taskId) ??
      state.tasks.find((item) => item.title.toLowerCase() === intent.taskId.toLowerCase());
    return {
      kind: "set_due",
      taskId: intent.taskId,
      title: task?.title ?? intent.taskId,
      type: task?.type ?? "homework",
      dueAt: intent.dueAt,
      estimatedMinutes: task?.estimatedMinutes ?? 0,
    };
  }
  return null;
}

export function voiceHeardSummary(pending: VoicePending, now = new Date()): VoiceHeardSummary {
  if (pending.kind === "add_task" || pending.kind === "set_due") {
    const due = new Date(pending.kind === "add_task" ? pending.task.dueAt : pending.dueAt);
    const minutes =
      pending.kind === "add_task" ? pending.task.estimatedMinutes : pending.estimatedMinutes;
    const name = pending.kind === "add_task" ? pending.task.title : pending.title;
    const type = pending.kind === "add_task" ? pending.task.type : pending.type;
    const date = formatDayLabel(due, now);
    const time = formatClock(
      `${String(due.getHours()).padStart(2, "0")}:${String(due.getMinutes()).padStart(2, "0")}`,
    );
    const minutesLabel = `${minutes} minutes`;
    return {
      name,
      type,
      date,
      time,
      minutes: minutesLabel,
      speak: speakHeard(name, type, date, time, minutesLabel),
    };
  }
  const event = pending.event;
  const date = event.specificDate
    ? event.specificDate
    : event.daysOfWeek.map((day) => formatWeekdayLong(day)).join(" and ");
  const time = `${formatClock(event.startTime)} – ${formatClock(event.endTime)}`;
  const span = Math.max(0, minutesFromMidnight(event.endTime) - minutesFromMidnight(event.startTime));
  const minutesLabel = `${span} minutes`;
  return {
    name: event.title,
    type: event.category,
    date,
    time,
    minutes: minutesLabel,
    speak: speakHeard(event.title, event.category, date, time, minutesLabel),
  };
}

function speakHeard(name: string, type: string, date: string, time: string, minutes: string): string {
  return `I heard ${name}, ${type}, ${date}, ${time}, ${minutes}. Save, edit, or cancel.`;
}

export function voiceConfirmChoice(text: string): "save" | "cancel" | "edit" | "other" {
  const value = text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!value) return "other";
  if (/^(yes|yeah|yep|yup|sure|save|thats right|that is right|do it|go ahead)\b/.test(value)) {
    return "save";
  }
  if (/^(no|nope|nah|cancel|never mind|nevermind|stop)\b/.test(value)) return "cancel";
  if (/^(edit|change|fix|wrong)\b/.test(value)) return "edit";
  return "other";
}

export function micErrorMessage(code: string): string | null {
  if (code === "not-allowed" || code === "service-not-allowed") return MIC_OFF_MESSAGE;
  if (code === "audio-capture") return NO_MIC_MESSAGE;
  return null;
}

export function isMicPermissionCode(code: string): boolean {
  return code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture";
}

export function beginVoiceSave(lock: { current: boolean }): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}
