"use client";

import dynamic from "next/dynamic";

const loading = () => <p className="text-sm text-[var(--ink-soft)]">Loading…</p>;

export const ClientHomeDashboard = dynamic(
  () => import("@/components/HomeDashboard").then((mod) => mod.HomeDashboard),
  { ssr: false, loading },
);

export const ClientTaskForm = dynamic(
  () => import("@/components/TaskForm").then((mod) => mod.TaskForm),
  { ssr: false, loading },
);

export const ClientWeekBoard = dynamic(
  () => import("@/components/WeekBoard").then((mod) => mod.WeekBoard),
  { ssr: false, loading },
);

export const ClientMonthBoard = dynamic(
  () => import("@/components/MonthBoard").then((mod) => mod.MonthBoard),
  { ssr: false, loading },
);
