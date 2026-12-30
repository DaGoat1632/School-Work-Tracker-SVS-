"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  CALENDAR_WEEKDAYS,
  calendarDays,
  chipForDate,
  combineDue,
  dateForChip,
  defaultMoveDueDraft,
  formatDuePreview,
  hhmmFromTimeInput,
  isCalendarDayPast,
  isDateChipPast,
  isDueInPast,
  isTimeChipPast,
  shiftCalendarMonth,
  TIME_PRESETS,
  timeChipId,
  type DateChipId,
} from "@/lib/moveDue";
import { PAST_DUE_INPUT_MESSAGE } from "@/lib/due";
import { monthLabel, startOfMonth, toISODate } from "@/lib/time";
import { wallFromDate } from "@/lib/wallClock";

const DATE_CHIPS: { id: DateChipId; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "nextMonday", label: "Next Monday" },
  { id: "other", label: "Other date" },
];

export function MoveDuePanel({
  now,
  onCancel,
  onSave,
}: {
  now: Date;
  onCancel: () => void;
  onSave: (iso: string) => void;
}) {
  const titleId = useId();
  const dateGroupId = useId();
  const timeGroupId = useId();
  const previewId = useId();
  const calendarId = useId();
  const timeInputId = useId();
  const draft = defaultMoveDueDraft(now);
  const [date, setDate] = useState(draft.date);
  const [hhmm, setHhmm] = useState(draft.hhmm);
  const [month, setMonth] = useState(() => startOfMonth(draft.date));
  const [showCalendar, setShowCalendar] = useState(false);
  const [showTimeInput, setShowTimeInput] = useState(false);
  const selectedRef = useRef<HTMLButtonElement>(null);

  const dateChip = chipForDate(date, now);
  const timeChip = timeChipId(hhmm);
  const preview = formatDuePreview(date, hhmm);
  const valid = !isDueInPast(date, hhmm, now);
  const days = useMemo(() => calendarDays(month), [month]);

  useEffect(() => {
    if (showCalendar) selectedRef.current?.focus();
  }, [showCalendar, date, month]);

  function pickDateChip(id: DateChipId) {
    if (id === "other") {
      setShowCalendar(true);
      setMonth(startOfMonth(date));
      return;
    }
    if (isDateChipPast(id, now)) return;
    const next = dateForChip(id, now);
    setDate(next);
    setMonth(startOfMonth(next));
    setShowCalendar(false);
  }

  function pickDay(next: Date) {
    if (isCalendarDayPast(next, now)) return;
    setDate(next);
    setMonth(startOfMonth(next));
    setShowCalendar(true);
  }

  function pickTime(next: string) {
    if (isTimeChipPast(date, next, now)) return;
    setHhmm(next);
    setShowTimeInput(false);
  }

  function moveCalendarFocus(delta: number) {
    const cursor = new Date(date);
    cursor.setDate(cursor.getDate() + delta);
    if (isCalendarDayPast(cursor, now)) return;
    setDate(cursor);
    setMonth(startOfMonth(cursor));
  }

  function save() {
    if (isDueInPast(date, hhmm, new Date())) return;
    onSave(wallFromDate(combineDue(date, hhmm)));
  }

  return (
    <div
      className="hw-move-due"
      role="group"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <p id={titleId} className="hw-move-title">
        Move due date
      </p>

      <div className={`hw-field ${valid ? "" : "invalid"}`}>
        <span id={dateGroupId}>Date</span>
        <div className="hw-hours" role="radiogroup" aria-labelledby={dateGroupId}>
          {DATE_CHIPS.map((chip) => {
            const disabled = chip.id !== "other" && isDateChipPast(chip.id, now);
            const selected = chip.id === "other" ? showCalendar || dateChip === "other" : dateChip === chip.id && !showCalendar;
            return (
              <button
                key={chip.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-disabled={disabled}
                disabled={disabled}
                className={`hw-hour ${selected ? "on" : ""}`}
                onClick={() => pickDateChip(chip.id)}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
        {!valid && <p className="due-error">{PAST_DUE_INPUT_MESSAGE}</p>}
      </div>

      {showCalendar && (
        <div className="hw-mini-cal" role="group" aria-labelledby={calendarId}>
          <div className="hw-mini-cal-head">
            <button
              type="button"
              className="hw-mini-nav"
              aria-label="Previous month"
              onClick={() => setMonth(shiftCalendarMonth(month, -1))}
            >
              Previous
            </button>
            <p id={calendarId} className="hw-mini-month">
              {monthLabel(month)}
            </p>
            <button
              type="button"
              className="hw-mini-nav"
              aria-label="Next month"
              onClick={() => setMonth(shiftCalendarMonth(month, 1))}
            >
              Next
            </button>
          </div>
          <div className="hw-mini-weekdays" aria-hidden>
            {CALENDAR_WEEKDAYS.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          <div className="hw-mini-grid" role="grid" aria-labelledby={calendarId}>
            {days.map((cell) => {
              const key = toISODate(cell);
              const past = isCalendarDayPast(cell, now);
              const selected = key === toISODate(date);
              const today = key === toISODate(now);
              const outside = cell.getMonth() !== month.getMonth();
              return (
                <button
                  key={key}
                  ref={selected ? selectedRef : undefined}
                  type="button"
                  role="gridcell"
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  aria-disabled={past}
                  disabled={past}
                  className={`hw-mini-cell ${outside ? "out" : ""} ${today ? "today" : ""} ${selected ? "selected" : ""}`}
                  onClick={() => pickDay(cell)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowRight") {
                      event.preventDefault();
                      moveCalendarFocus(1);
                    } else if (event.key === "ArrowLeft") {
                      event.preventDefault();
                      moveCalendarFocus(-1);
                    } else if (event.key === "ArrowDown") {
                      event.preventDefault();
                      moveCalendarFocus(7);
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      moveCalendarFocus(-7);
                    } else if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      pickDay(cell);
                    }
                  }}
                >
                  {cell.getDate()}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="hw-field">
        <span id={timeGroupId}>Time</span>
        <div className="hw-hours" role="radiogroup" aria-labelledby={timeGroupId}>
          {TIME_PRESETS.map((chip) => {
            const disabled = isTimeChipPast(date, chip.hhmm, now);
            const selected = timeChip === chip.id && !showTimeInput;
            return (
              <button
                key={chip.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-disabled={disabled}
                disabled={disabled}
                className={`hw-hour ${selected ? "on" : ""}`}
                onClick={() => pickTime(chip.hhmm)}
              >
                {chip.label}
              </button>
            );
          })}
          <button
            type="button"
            role="radio"
            aria-checked={showTimeInput || timeChip === "other"}
            className={`hw-hour ${showTimeInput || timeChip === "other" ? "on" : ""}`}
            onClick={() => setShowTimeInput(true)}
          >
            Other time
          </button>
        </div>
      </div>

      {showTimeInput && (
        <label className="hw-field" htmlFor={timeInputId}>
          <span>Custom time</span>
          <input
            id={timeInputId}
            type="time"
            className="hw-time-input"
            value={hhmm}
            onChange={(event) => {
              const next = hhmmFromTimeInput(event.target.value);
              if (next) setHhmm(next);
            }}
          />
        </label>
      )}

      <p id={previewId} className="hw-move-preview">
        {preview}
      </p>

      <div className="hw-edit-actions">
        <button type="button" className="hw-cancel" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="hw-save" disabled={!valid} onClick={save}>
          Save
        </button>
      </div>
    </div>
  );
}
