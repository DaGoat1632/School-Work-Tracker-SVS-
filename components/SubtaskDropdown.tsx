"use client";

import type { ReactNode } from "react";

function Chevron() {
  return (
    <svg
      className="hw-subtasks-chevron"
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

export function SubtaskDropdown({
  count,
  noun,
  label,
  children,
}: {
  count: number;
  noun: string;
  label?: string;
  children: ReactNode;
}) {
  if (count < 1) return null;
  const text = label ?? `${count} ${noun}${count === 1 ? "" : "s"}`;
  return (
    <details className="hw-subtasks">
      <summary className="hw-subtasks-summary">
        <Chevron />
        <span>{text}</span>
      </summary>
      <div className="hw-subtasks-body">{children}</div>
    </details>
  );
}
