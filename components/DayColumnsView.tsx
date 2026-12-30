"use client";

import { dayFreeView } from "@/lib/dayFree";
import { getCoachDayPlan, tasksDueOnDay } from "@/lib/planning";
import { eventColor } from "@/lib/labels";
import type { DayColumn } from "@/lib/plan";
import {
  formatClock,
  formatDuration,
  formatHoursMinutes,
  hourLabel,
  minutesOf,
} from "@/lib/format";
import { useStore } from "@/lib/store";
import { formatWeekday } from "@/lib/time";
import { commuteToEvent, locationHint, mapsRouteUrl } from "@/lib/travel";

const START_HOUR = 6;
const END_HOUR = 22;
const TOTAL_MIN = (END_HOUR - START_HOUR) * 60;

type TimelineItem = {
  id: string;
  title: string;
  startMin: number;
  endMin: number;
  kind: "work" | "event" | "travel" | "free" | "break" | "personal" | "due";
  color: string;
  minutes: number;
  status?: string;
  workId?: string;
  taskId?: string;
  mapsUrl?: string | null;
  locationNote?: string;
};

function buildItems(
  column: DayColumn,
  state: ReturnType<typeof useStore>["state"],
): TimelineItem[] {
  const items: TimelineItem[] = [];

  const dayEvents = [...column.dayEvents].sort(
    (a, b) => minutesOf(a.startTime) - minutesOf(b.startTime),
  );
  for (const [index, event] of dayEvents.entries()) {
    const start = minutesOf(event.startTime);
    const end = minutesOf(event.endTime);
    const previous = dayEvents[index - 1];
    const commute = commuteToEvent(event, previous);
    const mapsUrl = commute.show ? mapsRouteUrl(previous?.location, event.location) : null;
    if (mapsUrl) {
      items.push({
        id: `${event.id}-tb`,
        title: "check travel time",
        startMin: Math.max(0, start - commute.minutes),
        endMin: start,
        kind: "travel",
        color: "var(--travel)",
        minutes: commute.minutes,
        mapsUrl,
      });
    }
    items.push({
      id: event.id,
      title: event.title,
      startMin: start,
      endMin: end,
      kind: "event",
      color: eventColor(event.category),
      minutes: Math.max(0, end - start),
      locationNote: locationHint(previous, event),
    });
  }

  const coach = getCoachDayPlan(state, column.day);
  for (const item of coach.items) {
    const match =
      item.kind === "work" && item.taskId
        ? column.workBlocks.find(
            (block) =>
              block.taskId === item.taskId &&
              Math.abs(minutesOf(block.start) - item.startMin) <= 25,
          )
        : undefined;
    items.push({
      id: `${item.kind}-${item.startMin}-${item.title}`,
      title: `${item.emoji} ${item.title}`,
      startMin: item.startMin,
      endMin: item.endMin,
      kind: item.kind,
      color:
        item.kind === "work"
          ? "var(--work)"
          : item.kind === "break"
            ? "#c4843a"
            : item.kind === "personal"
              ? "#b56b4a"
              : "var(--ok)",
      minutes: item.minutes,
      status: match?.status,
      workId: match?.id,
      taskId: item.taskId,
    });
  }

  for (const task of tasksDueOnDay(state, column.day)) {
    const due = new Date(task.dueAt);
    const startMin = Math.max(6 * 60, due.getHours() * 60 + due.getMinutes());
    items.push({
      id: `due-${task.id}`,
      title: `📌 Due · ${task.title}`,
      startMin,
      endMin: startMin + 15,
      kind: "due",
      color: "#c45c4a",
      minutes: 15,
      taskId: task.id,
    });
  }

  return items.sort((a, b) => a.startMin - b.startMin);
}

function DayTimeline({
  column,
  compact = false,
}: {
  column: DayColumn;
  compact?: boolean;
}) {
  const { state, toggleBlockDone } = useStore();
  const now = new Date();
  const coach = getCoachDayPlan(state, column.day, now);
  const free = dayFreeView(state, column.day, now);
  const items = buildItems(column, state);
  const workMinutes = coach.workMinutes;
  const hours = Array.from(
    { length: END_HOUR - START_HOUR },
    (_, index) => START_HOUR + index,
  );
  const height = compact ? 420 : 640;

  return (
    <article className="timeline-card">
      <header className="timeline-head">
        <div>
          <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-soft)]">
            {formatWeekday(column.day)}
          </p>
          <p className="display text-3xl leading-none">{column.day.getDate()}</p>
        </div>
        <div className="text-right text-sm">
          <p style={{ color: "var(--ok)", fontWeight: 650 }}>
            {formatHoursMinutes(free.minutes)} free
          </p>
          <p className="text-[var(--ink-soft)]">
            {workMinutes > 0
              ? `${formatDuration(workMinutes)} planned work`
              : "No work recommended"}
          </p>
        </div>
      </header>

      {items.length === 0 ? (
        <p className="px-4 py-8 text-sm text-[var(--ink-soft)]">
          Nothing on the timeline for this day yet.
        </p>
      ) : (
        <>
          <ol className="timeline-list">
            {items.map((item) => (
              <li
                key={item.id}
                className={`timeline-row ${item.kind} ${item.status === "done" ? "done" : ""}`}
              >
                <div className="timeline-when">
                  <strong>{formatClock(toClock(item.startMin))}</strong>
                  <span>{formatDuration(item.minutes)}</span>
                </div>
                <div
                  className="timeline-block"
                  style={{ background: item.color }}
                >
                  <div className="timeline-block-main">
                    {item.mapsUrl ? (
                      <a
                        className="day-travel"
                        href={item.mapsUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {item.title}
                      </a>
                    ) : (
                      <p className="timeline-title">{item.title}</p>
                    )}
                    <p className="timeline-meta">
                      {formatClock(toClock(item.startMin))} –{" "}
                      {formatClock(toClock(item.endMin))}
                      {item.kind === "work" ? " · work" : ""}
                      {item.kind === "break" ? " · break" : ""}
                      {item.kind === "personal" ? " · personal" : ""}
                      {item.kind === "free" ? " · free time" : ""}
                      {item.kind === "due" ? " · due" : ""}
                    </p>
                    {item.locationNote ? (
                      <p className="day-travel-hint">{item.locationNote}</p>
                    ) : null}
                  </div>
                  {item.kind === "work" && item.workId && (
                    <label className="timeline-check">
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={item.status === "done"}
                        onChange={() => toggleBlockDone(item.workId!)}
                        aria-label={`Mark ${item.title} done`}
                      />
                      <span>Done</span>
                    </label>
                  )}
                </div>
              </li>
            ))}
          </ol>

          <div className="timeline-rail-wrap" style={{ height }}>
            <div className="timeline-hours">
              {hours.map((hour) => (
                <div
                  key={hour}
                  className="timeline-hour"
                  style={{
                    top: `${((hour - START_HOUR) * 60) / TOTAL_MIN * 100}%`,
                  }}
                >
                  {hourLabel(hour)}
                </div>
              ))}
            </div>
            <div className="timeline-rail">
              {hours.map((hour) => (
                <div
                  key={hour}
                  className="timeline-gridline"
                  style={{
                    top: `${((hour - START_HOUR) * 60) / TOTAL_MIN * 100}%`,
                  }}
                />
              ))}
              {items.map((item) => {
                const top =
                  ((Math.max(item.startMin, START_HOUR * 60) - START_HOUR * 60) /
                    TOTAL_MIN) *
                  100;
                const end = Math.min(item.endMin, END_HOUR * 60);
                const start = Math.max(item.startMin, START_HOUR * 60);
                const h = Math.max(((end - start) / TOTAL_MIN) * 100, 2.2);
                const block = (
                  <>
                    <strong>{item.title}</strong>
                    <span>{formatDuration(item.minutes)}</span>
                  </>
                );
                const style = {
                  top: `${top}%`,
                  height: `${h}%`,
                  background: item.color,
                  opacity:
                    item.status === "done"
                      ? 0.4
                      : item.kind === "break"
                        ? 0.85
                        : item.kind === "travel"
                          ? 0.7
                          : item.kind === "free"
                            ? 0.35
                            : item.kind === "due"
                              ? 0.9
                              : 0.95,
                } as const;
                return item.mapsUrl ? (
                  <a
                    key={`rail-${item.id}`}
                    className="timeline-rail-block"
                    href={item.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={style}
                    title={`${item.title} · ${formatDuration(item.minutes)}`}
                  >
                    {block}
                  </a>
                ) : (
                  <div
                    key={`rail-${item.id}`}
                    className="timeline-rail-block"
                    style={style}
                    title={`${item.title} · ${formatDuration(item.minutes)}`}
                  >
                    {block}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </article>
  );
}

function toClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function DayColumnsView({
  columns,
  layout = "week",
}: {
  columns: DayColumn[];
  layout?: "week" | "stack" | "month";
}) {
  const gridClass =
    layout === "week"
      ? "grid gap-4 xl:grid-cols-2"
      : layout === "month"
        ? "grid gap-4 lg:grid-cols-2"
        : "grid gap-4";

  return (
    <section className={gridClass}>
      {columns.map((column) => (
        <DayTimeline
          key={column.key}
          column={column}
          compact={layout !== "stack"}
        />
      ))}
    </section>
  );
}
