"use client";

import Link from "next/link";
import { useState } from "react";
import { IconClock, IconFlame, IconGauge, IconListCheck } from "@tabler/icons-react";
import { ScheduleEventCard } from "@/components/DayColumn";
import { MoveDuePanel } from "@/components/MoveDuePanel";
import { TypeIcon } from "@/components/TypeIcon";
import {
  homeLoad,
  streakHint,
  studyStreak,
  tonightWindow,
  upcomingDeadlineRows,
  weekTaskStats,
} from "@/lib/overview";
import { OverflowFix } from "@/components/OverflowFix";
import { InvertedTimesBanner } from "@/components/InvertedTimesBanner";
import { overflowList } from "@/lib/overflow";
import { listDayOverlaps, scheduleForHome } from "@/lib/schedule";
import { useStore } from "@/lib/store";
import { homeQuote } from "@/lib/quotes";
import { toISODate } from "@/lib/time";
import { glyphIcon, homeworkTypeGlyph } from "@/lib/typeIcons";

export function HomeDashboard() {
  const { state, hydrated, confirmTaskComplete, updateTask } = useStore();
  const now = new Date();
  const tonight = tonightWindow(state, now);
  const tasks = weekTaskStats(state, now);
  const load = homeLoad(state);
  const streak = studyStreak(state, now);
  const [movingDue, setMovingDue] = useState(false);
  const [confirmTurnIn, setConfirmTurnIn] = useState(false);
  const deadlines = upcomingDeadlineRows(state, now, 6);
  const today = scheduleForHome(state, now);
  const conflictIds = new Set(
    listDayOverlaps(toISODate(now), state).flatMap((hit) => [hit.leftId, hit.rightId]),
  );
  const overflows = overflowList(state, now);
  const otherWarnings = state.warnings.filter(
    (warning) => !overflows.some((item) => item.taskId === warning.taskId),
  );
  const urgentCount = deadlines.filter((row) => row.badge === "Urgent").length;
  const quote = hydrated ? homeQuote(state, now) : null;

  return (
    <div className="space-y-4">
      {quote ? (
        <p className="home-quote">
          “{quote.text}” <cite>— {quote.author}</cite>
        </p>
      ) : null}
      <section className="stat-grid">
        <article className="card stat-card p-4">
          <p className="label icon-row">
            <TypeIcon kind="free" icon={IconClock} />
            {tonight.heading}
          </p>
          <p className="value">{tonight.hoursLabel}</p>
          <p className="range">
            {tonight.rangeLabels.map((range) => (
              <span key={range} className="window-range">
                {range}
              </span>
            ))}
          </p>
        </article>
        <article className="card stat-card p-4">
          <p className="label icon-row">
            <TypeIcon kind="homework" icon={IconListCheck} />
            Tasks this week
          </p>
          <p className="value">{tasks.count}</p>
          <p className="hint">{tasks.urgent} urgent</p>
        </article>
        <article className="card stat-card p-4">
          <p className="label icon-row">
            <TypeIcon kind="study" icon={IconGauge} />
            Week load
          </p>
          <p className="value">{load.label}</p>
        </article>
        <article className="card stat-card p-4">
          <p className="label icon-row">
            <TypeIcon kind="sport" icon={IconFlame} />
            Streak
          </p>
          <p className="value">
            {streak} {streak === 1 ? "day" : "days"}
          </p>
          <p className="hint">{streakHint(streak, state, now)}</p>
        </article>
      </section>

      <InvertedTimesBanner />

      {(overflows.length > 0 || otherWarnings.length > 0) && (
        <section className="space-y-2">
          {overflows.map((item) => {
            const task = state.tasks.find((row) => row.id === item.taskId);
            if (!task) {
              return (
                <div key={item.taskId} className="home-warn">
                  ⚠ {item.message}
                </div>
              );
            }
            return <OverflowFix key={item.taskId} task={task} message={item.message} />;
          })}
          {otherWarnings.map((warning, index) => (
            <div key={`${warning.taskId ?? "warn"}-${index}`} className="home-warn">
              ⚠ {warning.message}
            </div>
          ))}
        </section>
      )}

      <section className="hero">
        <div className="hero-top">
          <p className="kicker">{tonight.heading}</p>
          <p className="hero-hours">{tonight.hoursLabel}</p>
        </div>
        {tonight.rangeLabels.length > 0 && (
          <p className="hero-chips">
            {tonight.rangeLabels.map((range) => (
              <span key={range} className="hero-chip">
                {range}
              </span>
            ))}
          </p>
        )}
        {tonight.heroLine ? <p className="hero-line">{tonight.heroLine}</p> : null}
        {tonight.afterHours && tonight.dueTonight ? (
          <>
            <p className="hero-due">{tonight.dueTonight.title} is due tonight</p>
            <div className="hero-actions">
              <button type="button" className="overflow-btn" onClick={() => setConfirmTurnIn(true)}>
                I turned it in
              </button>
              <button type="button" className="overflow-btn" onClick={() => setMovingDue(true)}>
                Move due date
              </button>
            </div>
            {confirmTurnIn ? (
              <div className="hero-move">
                <p>Mark {tonight.dueTonight.title} as done?</p>
                <div className="hero-actions" style={{ marginTop: "0.45rem" }}>
                  <button type="button" className="overflow-btn" onClick={() => setConfirmTurnIn(false)}>
                    Go back
                  </button>
                  <button
                    type="button"
                    className="overflow-btn primary"
                    onClick={() => {
                      confirmTaskComplete(tonight.dueTonight!.id);
                      setConfirmTurnIn(false);
                    }}
                  >
                    Yes, mark done
                  </button>
                </div>
              </div>
            ) : null}
            {movingDue ? (
              <div className="hero-move">
                <MoveDuePanel
                  now={now}
                  onCancel={() => setMovingDue(false)}
                  onSave={(iso) => {
                    updateTask(tonight.dueTonight!.id, { dueAt: iso });
                    setMovingDue(false);
                  }}
                />
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      <section className="home-split">
        <article className="card p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg">Upcoming deadlines</h2>
            {urgentCount > 0 && <span className="badge-count">{urgentCount} urgent</span>}
          </div>
          {deadlines.length === 0 ? (
            <p className="text-sm text-[var(--ink-soft)]">No open deadlines.</p>
          ) : (
            <ul className="space-y-3">
              {deadlines.map((row) => (
                <li key={row.task.id} className="flex items-start gap-3">
                  <TypeIcon
                    kind={homeworkTypeGlyph(row.task).kind}
                    icon={glyphIcon(homeworkTypeGlyph(row.task).glyph)}
                  />
                  <span
                    className={`dot mt-1.5 ${
                      row.pastDue ? "soon" : row.badge === "Urgent" ? "urgent" : row.badge === "Soon" ? "soon" : "ok"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{row.task.title}</p>
                    {row.dueToday ? (
                      <p className="text-xs" style={{ color: "#E24B4A" }}>
                        {row.task.title} — due today
                      </p>
                    ) : (
                      <p className="text-xs text-[var(--ink-soft)]">{row.neededLabel}</p>
                    )}
                  </div>
                  <span
                    className="text-sm"
                    style={row.pastDue ? { color: "var(--warn)" } : { color: "var(--ink-soft)" }}
                  >
                    {row.daysLabel}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="card p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg">Today&apos;s schedule</h2>
            {today.rows.length === 0 && (
              <Link href="/activities" className="text-sm" style={{ color: "var(--orange)" }}>
                + Add activity
              </Link>
            )}
          </div>
          {today.rows.length === 0 ? (
            <p className="text-sm text-[var(--ink-soft)]">Add your activities to see today&apos;s schedule</p>
          ) : (
            <div className="today-stack">
              {today.rows.map((row) => (
                <ScheduleEventCard
                  key={row.id}
                  row={row}
                  dateKey={toISODate(now)}
                  conflict={conflictIds.has(row.sessionId ?? row.activityId ?? row.id)}
                />
              ))}
            </div>
          )}
        </article>
      </section>
    </div>
  );
}
