"use client";

import { useState } from "react";
import { StudyRow } from "@/components/StudyRow";
import { formatClockRange } from "@/lib/format";
import { hoursPhrase } from "@/lib/overview";
import type { DayScheduleRow } from "@/lib/schedule";

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`schedule-chevron ${open ? "open" : ""}`}
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden
    >
      <path
        d="M4.2 2.4 8.4 6 4.2 9.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function barClass(row: DayScheduleRow): string {
  if (row.kind === "school") return "school";
  if (row.kind === "study") return "homework";
  if (row.kind === "free") return "free";
  if (row.category === "sports") return "sport";
  if (row.category === "commute") return "travel";
  return "club";
}

function hasTravel(row: DayScheduleRow) {
  return Boolean(row.travelBefore || row.travelAfter);
}

function TravelLegs({ row }: { row: DayScheduleRow }) {
  return (
    <ul className="schedule-legs">
      {row.travelBefore && row.start != null && (
        <li>
          <span>Travel before</span>
          <span>{formatClockRange(row.travelBefore.startMin, row.travelBefore.endMin)}</span>
        </li>
      )}
      {row.start != null && row.end != null && (
        <li>
          <span>{row.title}</span>
          <span>{formatClockRange(row.start, row.end)}</span>
        </li>
      )}
      {row.travelAfter && (
        <li>
          <span>Travel after</span>
          <span>{formatClockRange(row.travelAfter.startMin, row.travelAfter.endMin)}</span>
        </li>
      )}
    </ul>
  );
}

export function ScheduleRows({
  rows,
  layout,
}: {
  rows: DayScheduleRow[];
  layout: "home" | "week";
}) {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  function toggle(id: string) {
    setOpenIds((current) => ({ ...current, [id]: !current[id] }));
  }

  return (
    <ul className={layout === "week" ? "pb-3 week-study-list" : undefined}>
      {rows.map((row) => {
        if (row.kind === "due") {
          return (
            <li key={row.id} className={layout === "week" ? "due-flag week-due" : "due-flag"}>
              {row.title}
            </li>
          );
        }

        if (row.kind === "study") {
          return <StudyRow key={row.id} row={row} />;
        }

        const expandable = hasTravel(row);
        const open = Boolean(openIds[row.id]);
        const time =
          row.start != null && row.end != null ? formatClockRange(row.start, row.end) : "";
        const detail =
          row.detail ??
          (row.kind === "free" && row.start != null && row.end != null
            ? hoursPhrase(row.end - row.start)
            : time
              ? `until ${time.split(" – ")[1] ?? ""}`
              : undefined);

        if (layout === "home") {
          if (expandable) {
            return (
              <li key={row.id}>
                <button
                  type="button"
                  className="schedule-row-btn"
                  aria-expanded={open}
                  aria-label={`${row.title}, ${row.detail ?? "travel details"}`}
                  onClick={() => toggle(row.id)}
                >
                  <span className={`bar ${barClass(row)}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{row.title}</p>
                    <p className="text-xs text-[var(--ink-soft)]">{time}</p>
                    {row.detail && <p className="text-xs text-[var(--ink-soft)]">{row.detail}</p>}
                  </div>
                  <Chevron open={open} />
                </button>
                {open && <TravelLegs row={row} />}
              </li>
            );
          }

          return (
            <li key={row.id} className="schedule-row">
              <span className={`bar ${barClass(row)}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm">{row.title}</p>
                <p className="text-xs text-[var(--ink-soft)]">{time}</p>
              </div>
            </li>
          );
        }

        if (expandable) {
          return (
            <li key={row.id}>
              <button
                type="button"
                className="week-block week-block-btn"
                aria-expanded={open}
                aria-label={`${row.title}, ${row.detail ?? "travel details"}`}
                onClick={() => toggle(row.id)}
              >
                <span className="week-time">{time}</span>
                <span className={`bar ${barClass(row)}`} />
                <div>
                  <p className="week-name">{row.title}</p>
                  {row.detail && <p className="week-detail">{row.detail}</p>}
                </div>
                <Chevron open={open} />
              </button>
              {open && <TravelLegs row={row} />}
            </li>
          );
        }

        const showRange = row.kind === "school" || row.kind === "activity";
        return (
          <li key={row.id} className="week-block">
            <span className="week-time">{showRange ? time : time.split(" – ")[0]}</span>
            <span className={`bar ${barClass(row)}`} />
            <div>
              <p className="week-name">{row.title}</p>
              <p className="week-detail">{detail}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
