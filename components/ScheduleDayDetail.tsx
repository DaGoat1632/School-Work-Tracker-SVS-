"use client";

import { formatClockRange, formatDuration } from "@/lib/format";
import { ScheduleRows } from "@/components/ScheduleRows";
import { dayHasConflict, freeMinutesLabel } from "@/lib/overview";
import { listDayOverlaps, scheduleForMonthPanel, scheduleForWeekPanel } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import { formatWeekdayLong, toISODate, weekday } from "@/lib/time";

export function ScheduleDayDetail({
  day,
  now = new Date(),
  surface = "week",
}: {
  day: Date;
  now?: Date;
  surface?: "week" | "month";
}) {
  const { state } = useStore();
  const dateKey = toISODate(day);
  const conflict = dayHasConflict(state, day);
  const schedule =
    surface === "month" ? scheduleForMonthPanel(state, day) : scheduleForWeekPanel(state, day);
  const timeHits = listDayOverlaps(dateKey, state);

  return (
    <article className={`card overflow-hidden ${conflict ? "day-alert" : ""}`}>
      <div className="day-card-head">
        <p className="day-title">
          {formatWeekdayLong(weekday(day))}{" "}
          {day.toLocaleDateString([], { month: "short", day: "numeric" })}
        </p>
        <p className="free-mins">{freeMinutesLabel(schedule.freeMinutes)}</p>
      </div>
      {timeHits.map((hit) => (
        <p key={`${hit.leftId}-${hit.rightId}`} className="conflict-note">
          ⚠ {hit.leftTitle} overlaps {hit.rightTitle} (
          {formatClockRange(hit.leftStart, hit.leftEnd)} and{" "}
          {formatClockRange(hit.rightStart, hit.rightEnd)}, {formatDuration(hit.overlapMinutes)}{" "}
          overlap)
        </p>
      ))}
      {schedule.rows.length === 0 ? (
        <div className="open-day">
          <p>No school or activities. A good day to get ahead.</p>
        </div>
      ) : (
        <ScheduleRows rows={schedule.rows} layout="week" />
      )}
    </article>
  );
}
