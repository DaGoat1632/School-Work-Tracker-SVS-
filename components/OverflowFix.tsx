"use client";

import Link from "next/link";
import { useState } from "react";
import { extraStudyOffer } from "@/lib/overflow";
import { formatClock } from "@/lib/format";
import { useStore } from "@/lib/store";
import type { Task } from "@/lib/types";

export function OverflowFix({
  task,
  message,
  compact = false,
}: {
  task: Task;
  message: string;
  compact?: boolean;
}) {
  const { state, allowExtraStudy, remindOverflowRest } = useStore();
  const [askExtra, setAskExtra] = useState(false);
  const offer = extraStudyOffer(task, state);

  return (
    <div className={compact ? "overflow-fix compact" : "overflow-fix"}>
      <p className={compact ? "task-warn" : undefined}>⚠ {message}</p>
      <div className="overflow-actions">
        <Link href={`/homework?edit=${encodeURIComponent(task.id)}&field=due`} className="overflow-btn">
          Change due date
        </Link>
        <Link href={`/homework?edit=${encodeURIComponent(task.id)}&field=minutes`} className="overflow-btn">
          Change time needed
        </Link>
        <button type="button" className="overflow-btn" onClick={() => setAskExtra(true)}>
          Allow extra study time that day
        </button>
        <button type="button" className="overflow-btn" onClick={() => remindOverflowRest(task.id)}>
          Plan what fits and remind me about the rest
        </button>
      </div>
      {askExtra && (
        <div className="overflow-confirm">
          {offer ? (
            <>
              <p>
                Allow extra study time on {offer.dayLabel}? That goes past the usual{" "}
                {Math.round(offer.usualCap / 60)}-hour day limit. It still will not overlap school,
                activities, or other study, or go past No work after {formatClock(offer.noWorkAfter)}.
              </p>
              <div className="overflow-actions">
                <button
                  type="button"
                  className="overflow-btn primary"
                  onClick={() => {
                    allowExtraStudy(task.id);
                    setAskExtra(false);
                  }}
                >
                  Yes, allow extra time
                </button>
                <button type="button" className="overflow-btn" onClick={() => setAskExtra(false)}>
                  Not now
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                There is no extra clock time before this is due without overlapping school, activities,
                or other study, or going past No work after.
              </p>
              <button type="button" className="overflow-btn" onClick={() => setAskExtra(false)}>
                OK
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
