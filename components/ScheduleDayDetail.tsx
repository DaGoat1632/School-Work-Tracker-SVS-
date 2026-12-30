"use client";

import { DayColumn } from "@/components/DayColumn";
import { formatClockRange, formatDuration } from "@/lib/format";
import { listDayOverlaps } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import { toISODate } from "@/lib/time";

export function ScheduleDayDetail({
  day,
  now = new Date(),
}: {
  day: Date;
  now?: Date;
  surface?: "week" | "month";
}) {
  const { state } = useStore();
  const dateKey = toISODate(day);
  const timeHits = listDayOverlaps(dateKey, state);
  const today = dateKey === toISODate(now);

  return (
    <div className="day-view">
      {timeHits.map((hit) => (
        <p key={`${hit.leftId}-${hit.rightId}`} className="conflict-note">
          ⚠ {hit.leftTitle} overlaps {hit.rightTitle} (
          {formatClockRange(hit.leftStart, hit.leftEnd)} and{" "}
          {formatClockRange(hit.rightStart, hit.rightEnd)}, {formatDuration(hit.overlapMinutes)}{" "}
          overlap)
        </p>
      ))}
      <DayColumn day={day} today={today} size="day" openDayOnHeader={false} />
    </div>
  );
}
