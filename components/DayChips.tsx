"use client";

import { DAYS_MON_FIRST, storedWeekday } from "@/lib/time";

export function DayChips({
  value,
  onToggle,
}: {
  value: number[];
  onToggle: (storedDay: number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {DAYS_MON_FIRST.map((name) => {
        const stored = storedWeekday(name);
        const active = value.includes(stored);
        return (
          <button
            key={name}
            type="button"
            onClick={() => onToggle(stored)}
            className={`rounded-full px-3 py-1 text-sm ${
              active ? "bg-[var(--ink)] text-[#f7efe3]" : "border border-[var(--line)]"
            }`}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}
