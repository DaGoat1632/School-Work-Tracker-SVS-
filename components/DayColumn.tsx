"use client";

import { useState } from "react";
import { CancelActivityDialog } from "@/components/CancelActivityDialog";
import { TypeIcon } from "@/components/TypeIcon";
import { formatClockRange, scheduleTypeLine } from "@/lib/format";
import { TASK_TYPES } from "@/lib/labels";
import { freeMinutesLabel } from "@/lib/overview";
import { studyCardTitle } from "@/lib/plannedWork";
import { listDayOverlaps, scheduleForWeekPanel, type DayScheduleRow } from "@/lib/schedule";
import { useScheduleDetail } from "@/components/scheduleDetailContext";
import { useStore } from "@/lib/store";
import { formatWeekday, toISODate } from "@/lib/time";
import { glyphIcon, scheduleRowTypeGlyph } from "@/lib/typeIcons";

function toneClass(row: DayScheduleRow): string {
  if (row.kind === "due") return "risk";
  if (row.kind === "study") return "homework";
  if (row.kind === "school") return "school";
  if (row.kind === "free") return "free";
  if (row.category === "sports") return "sport";
  if (row.category === "commute") return "travel";
  return "club";
}

function occupancyId(row: DayScheduleRow) {
  return row.sessionId ?? row.activityId ?? row.id;
}

export function ScheduleEventCard({
  row,
  dateKey,
  conflict = false,
}: {
  row: DayScheduleRow;
  dateKey: string;
  conflict?: boolean;
}) {
  const { state, clickSessionDone } = useStore();
  const detail = useScheduleDetail();
  const [cancelOpen, setCancelOpen] = useState(false);
  const task = row.taskId ? state.tasks.find((item) => item.id === row.taskId) : undefined;
  const typeLabel =
    row.kind === "study"
      ? (TASK_TYPES.find((item) => item.value === task?.type)?.label ?? "Homework")
      : row.kind === "due"
        ? "Due"
        : row.kind === "school"
          ? "School"
          : row.kind === "free"
            ? "Free"
            : row.category === "sports"
              ? "Sports"
              : "Activity";
  const minutes = row.start != null && row.end != null ? Math.max(0, row.end - row.start) : 0;
  const time =
    row.start != null && row.end != null ? formatClockRange(row.start, row.end) : "";
  const session = row.sessionId
    ? state.studySessions.find((item) => item.id === row.sessionId)
    : undefined;
  const title =
    row.kind === "study"
      ? studyCardTitle(task, session).replace(/^Completed · /, "")
      : row.title;
  const done = Boolean(row.completed);
  const visual = scheduleRowTypeGlyph(row, task);
  const travelIcon = glyphIcon("bus");
  const travel = row.travelBefore;

  return (
    <div>
      {travel?.mapsUrl ? (
        <a
          className="day-travel"
          href={travel.mapsUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
        >
          <TypeIcon kind="travel" icon={travelIcon} />
          check travel time
        </a>
      ) : row.travelHint ? (
        <p className="day-travel-hint">{row.travelHint}</p>
      ) : null}
      <div
        className={`day-card ${toneClass(row)} ${done ? "done" : ""} ${conflict ? "conflict" : ""} ${row.compactCompleted ? "completed-line" : ""}`}
      >
        <button
          type="button"
          className="day-card-open"
          aria-label={`${title} details`}
          onClick={() => detail.openItem(dateKey, row.id)}
        >
          <div className="day-card-inner">
            <TypeIcon
              kind={conflict ? "conflict" : visual.kind}
              icon={glyphIcon(conflict ? "alert-triangle" : visual.glyph)}
            />
            <div className="day-card-body">
              {row.kind === "study" && (task?.type === "test" || task?.type === "quiz") && !row.compactCompleted && (
                <p className="day-card-badge">{task.type === "quiz" ? "Quiz" : "Test"}</p>
              )}
              <p className="day-card-title">{row.compactCompleted ? `Completed · ${title.replace(/^Completed · /, "")}` : title}</p>
              {time && !row.compactCompleted ? <p className="day-card-time">{time}</p> : null}
              {!row.compactCompleted && (
                <p className="day-card-meta">{scheduleTypeLine(typeLabel, minutes, Boolean(time), conflict)}</p>
              )}
            </div>
          </div>
        </button>
        {row.kind === "study" && row.sessionId && (
          <button
            type="button"
            className="day-card-done"
            aria-label={done ? `Mark ${title} not done` : `Mark ${title} done`}
            aria-pressed={done}
            onClick={(event) => {
              event.stopPropagation();
              clickSessionDone(row.sessionId!);
            }}
          >
            <span className={`round-check ${done ? "on" : ""}`} aria-hidden />
            {done ? "Undo" : "Done"}
          </button>
        )}
        {(row.kind === "activity" || row.kind === "school") && row.activityId && (
          <button
            type="button"
            className="day-card-done"
            onClick={(event) => {
              event.stopPropagation();
              setCancelOpen(true);
            }}
          >
            Cancel
          </button>
        )}
      </div>
      {cancelOpen && row.activityId ? (
        <CancelActivityDialog
          eventId={row.activityId}
          dateKey={dateKey}
          onClose={() => setCancelOpen(false)}
        />
      ) : null}
    </div>
  );
}

export function DayColumn({
  day,
  selected = false,
  today = false,
  onSelect,
  size = "week",
  openDayOnHeader = true,
}: {
  day: Date;
  selected?: boolean;
  today?: boolean;
  onSelect?: () => void;
  size?: "week" | "day";
  openDayOnHeader?: boolean;
}) {
  const { state } = useStore();
  const detail = useScheduleDetail();
  const now = new Date();
  const schedule = scheduleForWeekPanel(state, day, now);
  const overlaps = listDayOverlaps(toISODate(day), state);
  const conflictIds = new Set(overlaps.flatMap((hit) => [hit.leftId, hit.rightId]));
  const cards = schedule.rows.filter((row) => row.kind !== "free");

  return (
    <article
      className={`day-col ${size} ${today ? "today" : ""} ${selected ? "selected" : ""}`}
    >
      <header className="day-col-head">
        {openDayOnHeader || onSelect ? (
          <button
            type="button"
            className="day-col-select"
            aria-label={`${formatWeekday(day)} ${day.getDate()} full list`}
            onClick={() => {
              onSelect?.();
              if (openDayOnHeader) detail.openDay(toISODate(day));
            }}
          >
            <ColumnHead day={day} freeMinutes={schedule.freeMinutes} />
          </button>
        ) : (
          <ColumnHead day={day} freeMinutes={schedule.freeMinutes} />
        )}
      </header>

      <div className="day-col-cards">
        {cards.map((row) => (
          <ScheduleEventCard
            key={row.id}
            row={row}
            dateKey={toISODate(day)}
            conflict={conflictIds.has(occupancyId(row))}
          />
        ))}
        {cards.length === 0 && <p className="day-col-empty">free</p>}
      </div>
    </article>
  );
}

function ColumnHead({ day, freeMinutes }: { day: Date; freeMinutes: number }) {
  return (
    <>
      <p className="day-col-dow">{formatWeekday(day)}</p>
      <p className="day-col-num">{day.getDate()}</p>
      <p className="day-col-free">{freeMinutesLabel(freeMinutes)}</p>
    </>
  );
}
