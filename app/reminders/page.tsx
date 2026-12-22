"use client";

import { TypeIcon } from "@/components/TypeIcon";
import { generatePlanningNotifications } from "@/lib/planning";
import { studySessionReminders } from "@/lib/studyReminders";
import { useStore } from "@/lib/store";
import { glyphIcon, reminderGlyph } from "@/lib/typeIcons";

function calm(text: string): string {
  try {
    return text.replace(/\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim();
  } catch {
    return text.replace(/\s+/g, " ").trim();
  }
}

export default function RemindersPage() {
  const { state, dismissNotification } = useStore();
  const dismissed = new Set(state.dismissedNotificationIds ?? []);
  const notes = [
    ...studySessionReminders(state),
    ...generatePlanningNotifications(state),
  ].filter((note) => !dismissed.has(note.id));

  if (notes.length === 0) {
    return (
      <div className="card p-5 text-sm text-[var(--ink-soft)]">
        Nothing waiting. You are clear for now.
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {notes.map((note) => (
        <li key={note.id} className="card p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="icon-row flex-1">
              <TypeIcon
                kind={reminderGlyph(note.kind).kind}
                icon={glyphIcon(reminderGlyph(note.kind).glyph)}
              />
              <div className="min-w-0">
              <p className="chip mb-2">
                {note.urgency === "urgent"
                  ? "Urgent"
                  : note.urgency === "important"
                    ? "Soon"
                    : "OK"}
              </p>
              <p className="text-sm">{calm(note.title)}</p>
              <p className="mt-1 text-xs text-[var(--ink-soft)]">{calm(note.message)}</p>
              </div>
            </div>
            <button
              type="button"
              className="btn ghost"
              onClick={() => dismissNotification(note.id)}
            >
              Dismiss
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
