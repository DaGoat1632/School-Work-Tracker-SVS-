"use client";

import { useState } from "react";
import { ActivityTypeNav } from "@/components/ActivityTypeNav";
import { EventForm } from "@/components/EventForm";
import { TypeIcon } from "@/components/TypeIcon";
import { formatClock } from "@/lib/format";
import { EVENT_CATEGORIES } from "@/lib/labels";
import { useStore } from "@/lib/store";
import { DAYS_MON_FIRST, formatWeekdayLong, weekdayName } from "@/lib/time";
import { activityTypeGlyph, glyphIcon } from "@/lib/typeIcons";

export default function ActivitiesPage() {
  const { state, removeEvent } = useStore();
  const [editingId, setEditingId] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <ActivityTypeNav />

      {state.events.length === 0 && (
        <div className="card p-5 text-sm text-[var(--ink-soft)]">No activities yet.</div>
      )}

      {state.events.map((event) => (
        <article key={event.id} className="card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="icon-row flex-1">
              <TypeIcon
                kind={activityTypeGlyph(event.title, event.category).kind}
                icon={glyphIcon(activityTypeGlyph(event.title, event.category).glyph)}
              />
              <div className="min-w-0">
                <p className="text-sm">{event.title}</p>
                <p className="mt-1 text-xs text-[var(--ink-soft)]">
                  {EVENT_CATEGORIES.find((item) => item.value === event.category)?.label} ·{" "}
                  {formatClock(event.startTime)} – {formatClock(event.endTime)}
                  {event.location ? ` · ${event.location}` : ""}
                  {event.specificDate
                    ? ` · ${String(event.specificDate).slice(0, 10)}`
                    : event.daysOfWeek?.length
                      ? ` · ${[...event.daysOfWeek]
                          .sort(
                            (a, b) =>
                              DAYS_MON_FIRST.indexOf(weekdayName(a)) -
                              DAYS_MON_FIRST.indexOf(weekdayName(b)),
                          )
                          .map((day) => formatWeekdayLong(day).slice(0, 3))
                          .join(", ")}`
                      : ""}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn secondary"
                type="button"
                onClick={() => setEditingId(editingId === event.id ? null : event.id)}
              >
                {editingId === event.id ? "Close" : "Edit"}
              </button>
              <button className="btn ghost" type="button" onClick={() => removeEvent(event.id)}>
                Remove
              </button>
            </div>
          </div>
          {editingId === event.id ? (
            <div className="mt-4">
              <EventForm
                key={event.id}
                event={event}
                heading="Edit activity"
                blurb="Change the title, time, days, location, or travel."
                defaultCategory={event.category}
                onCancel={() => setEditingId(null)}
                onSaved={() => setEditingId(null)}
              />
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
