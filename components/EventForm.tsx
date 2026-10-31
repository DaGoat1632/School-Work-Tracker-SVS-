"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ActivityTypeNav } from "@/components/ActivityTypeNav";
import { EVENT_CATEGORIES } from "@/lib/labels";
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
}: {
  heading?: string;
  blurb?: string;
  defaultCategory?: EventCategory;
  lockedCategory?: EventCategory;
  titlePlaceholder?: string;
}) {
  const { addEvent, state } = useStore();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<EventCategory>(
    lockedCategory ?? defaultCategory,
  );
  const [startTime, setStartTime] = useState("16:30");
  const [endTime, setEndTime] = useState("18:00");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([2, 4]);
  const [specificDate, setSpecificDate] = useState("");
  const [travelMinutesBefore, setTravelMinutesBefore] = useState(15);
  const [travelMinutesAfter, setTravelMinutesAfter] = useState(15);
  const [saved, setSaved] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);

  const draft: Omit<FixedEvent, "id"> = useMemo(
    () => ({
      title: title.trim() || "New activity",
      category: lockedCategory ?? category,
      startTime,
      endTime,
      daysOfWeek: specificDate ? [] : daysOfWeek,
      specificDate: specificDate || undefined,
      travelMinutesBefore,
      travelMinutesAfter,
    }),
    [
      title,
      lockedCategory,
      category,
      startTime,
      endTime,
      specificDate,
      daysOfWeek,
      travelMinutesBefore,
      travelMinutesAfter,
    ],
  );

  const taskTitles = useMemo(
    () => Object.fromEntries(state.tasks.map((task) => [task.id, task.title])),
    [state.tasks],
  );

  const liveConflicts = useMemo(
    () =>
      title.trim()
        ? detectTimeConflicts(draft, state.events, state.studySessions, new Date(), taskTitles)
        : [],
    [draft, state.events, state.studySessions, taskTitles, title],
  );

  function toggleDay(day: number) {
    setDaysOfWeek((current) =>
      current.includes(day)
        ? current.filter((item) => item !== day)
        : [...current, day],
    );
  }

  function save() {
    addEvent(draft);
    setTitle("");
    setSaved(true);
    setConflictOpen(false);
    router.push("/activities");
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    const hits = detectTimeConflicts(
      draft,
      state.events,
      state.studySessions,
      new Date(),
      taskTitles,
    );
    if (hits.length > 0) {
      setConflictOpen(true);
      return;
    }
    save();
  }

  return (
    <div className="space-y-4">
      <ActivityTypeNav />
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
              <button type="button" className="btn work" onClick={save}>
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
        <label className="field">
          Ends
          <input
            type="time"
            value={endTime}
            onChange={(event) => setEndTime(event.target.value)}
            required
          />
        </label>
        <label className="field">
          Travel before (min)
          <input
            type="number"
            min={0}
            value={travelMinutesBefore}
            onChange={(event) =>
              setTravelMinutesBefore(Number(event.target.value))
            }
          />
        </label>
        <label className="field">
          Travel after (min)
          <input
            type="number"
            min={0}
            value={travelMinutesAfter}
            onChange={(event) =>
              setTravelMinutesAfter(Number(event.target.value))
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
        <button className="btn" type="submit">
          Save
        </button>
        {saved && (
          <p className="text-sm" style={{ color: "var(--ok)" }}>
            Saved. Keep adding, then generate your plan.
          </p>
        )}
      </div>
    </form>
    </div>
  );
}
