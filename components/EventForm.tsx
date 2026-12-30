"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ActivityTypeNav } from "@/components/ActivityTypeNav";
import { EVENT_CATEGORIES } from "@/lib/labels";
import { activityTimeConflicts } from "@/lib/displaceStudy";
import { END_AFTER_START_MESSAGE, eventEndIsAfterStart } from "@/lib/eventTimes";
import { detectTimeConflicts, formatConflictMessage } from "@/lib/planning";
import { useStore } from "@/lib/store";
import { DayChips } from "@/components/DayChips";
import type { EventCategory, FixedEvent } from "@/lib/types";

export function EventForm({
  heading = "Add a life block",
  blurb = "Fixed time that work must plan around.",
  defaultCategory = "sports",
  lockedCategory,
  titlePlaceholder = "Soccer, robotics, shift, family dinner...",
  defaultTitle = "",
  defaultStartTime = "16:30",
  defaultEndTime = "18:00",
  defaultDaysOfWeek = [2, 4],
  event,
  onCancel,
  onSaved,
}: {
  heading?: string;
  blurb?: string;
  defaultCategory?: EventCategory;
  lockedCategory?: EventCategory;
  titlePlaceholder?: string;
  defaultTitle?: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  defaultDaysOfWeek?: number[];
  event?: FixedEvent;
  onCancel?: () => void;
  onSaved?: () => void;
}) {
  const { addEvent, updateEvent, state } = useStore();
  const router = useRouter();
  const editing = Boolean(event);
  const [title, setTitle] = useState(event?.title ?? defaultTitle);
  const [category, setCategory] = useState<EventCategory>(
    event?.category ?? lockedCategory ?? defaultCategory,
  );
  const [startTime, setStartTime] = useState(event?.startTime ?? defaultStartTime);
  const [endTime, setEndTime] = useState(event?.endTime ?? defaultEndTime);
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(
    event?.daysOfWeek?.length ? event.daysOfWeek : defaultDaysOfWeek,
  );
  const [specificDate, setSpecificDate] = useState((event?.specificDate ?? "").slice(0, 10));
  const [location, setLocation] = useState(event?.location ?? "");
  const [travelMinutesBefore, setTravelMinutesBefore] = useState(
    event?.travelMinutesBefore ?? 15,
  );
  const [saved, setSaved] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);

  const draft: Omit<FixedEvent, "id"> & { id?: string } = useMemo(
    () => ({
      id: event?.id,
      title: title.trim() || "New activity",
      category: lockedCategory ?? category,
      startTime,
      endTime,
      daysOfWeek: specificDate ? [] : daysOfWeek,
      specificDate: specificDate || undefined,
      location: location.trim(),
      travelMinutesBefore,
      travelMinutesAfter: 0,
    }),
    [
      title,
      lockedCategory,
      category,
      startTime,
      endTime,
      specificDate,
      daysOfWeek,
      location,
      travelMinutesBefore,
      event?.id,
    ],
  );

  const taskTitles = useMemo(
    () => Object.fromEntries(state.tasks.map((task) => [task.id, task.title])),
    [state.tasks],
  );

  const liveConflicts = useMemo(
    () =>
      title.trim()
        ? activityTimeConflicts(
            detectTimeConflicts(draft, state.events, state.studySessions, new Date(), taskTitles),
            draft.id,
          )
        : [],
    [draft, state.events, state.studySessions, taskTitles, title],
  );

  const endInvalid = !eventEndIsAfterStart(startTime, endTime);

  function toggleDay(day: number) {
    setDaysOfWeek((current) =>
      current.includes(day)
        ? current.filter((item) => item !== day)
        : [...current, day],
    );
  }

  function save() {
    if (endInvalid || !title.trim()) return;
    const { id: _id, ...fields } = draft;
    if (event) {
      if (!updateEvent(event.id, fields, event)) return;
      setConflictOpen(false);
      onSaved?.();
      return;
    }
    if (!addEvent(fields)) return;
    setTitle("");
    setSaved(true);
    setConflictOpen(false);
    onSaved?.();
    router.push("/activities");
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (endInvalid || !title.trim()) return;
    const hits = activityTimeConflicts(
      detectTimeConflicts(draft, state.events, state.studySessions, new Date(), taskTitles),
      draft.id,
    );
    if (hits.length > 0) {
      setConflictOpen(true);
      return;
    }
    save();
  }

  return (
    <div className="space-y-4">
      {editing ? null : <ActivityTypeNav />}
      <form className="card p-5" onSubmit={onSubmit}>
        <h2 className="text-2xl">{heading}</h2>
        <p className="mt-1 mb-4 text-sm text-[var(--ink-soft)]">{blurb}</p>
        {(conflictOpen || liveConflicts.length > 0) && (
          <div className="warn-card mb-4 whitespace-pre-line">
            <strong>Time conflict</strong>
            <div className="mt-2 space-y-2 text-sm text-[var(--ink-soft)]">
              {(conflictOpen ? liveConflicts : liveConflicts.slice(0, 2)).map(
                (hit) => (
                  <p key={`${hit.dateKey}-${hit.right.id}`}>
                    {formatConflictMessage(hit)}
                  </p>
                ),
              )}
            </div>
            <p className="mt-2 text-sm">Existing activities were not changed.</p>
            {conflictOpen && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setConflictOpen(false)}
                >
                  Edit time
                </button>
                <button type="button" className="btn work" onClick={save} disabled={endInvalid}>
                  Keep anyway
                </button>
              </div>
            )}
          </div>
        )}
        <div className="grid-form">
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            Title
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={titlePlaceholder}
              required
            />
          </label>
          {!lockedCategory && (
            <label className="field">
              Category
              <select
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as EventCategory)
                }
              >
                {EVENT_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            One-off date
            <input
              type="date"
              value={specificDate}
              onChange={(event) => setSpecificDate(event.target.value)}
            />
          </label>
          <label className="field">
            Starts
            <input
              type="time"
              value={startTime}
              onChange={(event) => setStartTime(event.target.value)}
              required
            />
          </label>
          <label className={`field ${endInvalid ? "invalid" : ""}`}>
            Ends
            <input
              type="time"
              value={endTime}
              onChange={(event) => setEndTime(event.target.value)}
              required
              aria-invalid={endInvalid}
            />
            {endInvalid ? <p className="due-error">{END_AFTER_START_MESSAGE}</p> : null}
          </label>
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            Location
            <input
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              placeholder="Address or Google Maps link"
            />
          </label>
          <label className="field">
            Travel here (min)
            <input
              type="number"
              min={0}
              value={travelMinutesBefore}
              onChange={(event) =>
                setTravelMinutesBefore(Number(event.target.value))
              }
            />
          </label>
        </div>
        {!specificDate && (
          <div className="mt-4">
            <p className="mb-2 text-sm text-[var(--ink-soft)]">Repeats on</p>
            <DayChips value={daysOfWeek} onToggle={toggleDay} />
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button className="btn" type="submit" disabled={endInvalid}>
            {editing ? "Save changes" : "Save"}
          </button>
          {editing && onCancel ? (
            <button type="button" className="btn secondary" onClick={onCancel}>
              Cancel
            </button>
          ) : null}
          {saved && !editing && (
            <p className="text-sm" style={{ color: "var(--ok)" }}>
              Saved. Keep adding, then generate your plan.
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
