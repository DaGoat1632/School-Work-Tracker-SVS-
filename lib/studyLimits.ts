import { DEFAULT_PREFERENCES, type Preferences } from "./types";

export function workBlockMinutes(
  prefs?: Pick<Preferences, "workBlockMinutes"> | null,
): number {
  const value = prefs?.workBlockMinutes ?? DEFAULT_PREFERENCES.workBlockMinutes;
  return Math.max(15, Math.round(value));
}

export function breakMinutes(prefs?: Pick<Preferences, "breakMinutes"> | null): number {
  const value = prefs?.breakMinutes ?? DEFAULT_PREFERENCES.breakMinutes;
  return Math.max(0, Math.round(value));
}

/** Study occupies its clock span, then a break so the next block cannot start sooner. */
export function occupancyWithBreaks(
  sessions: { dateKey: string; startMin: number; endMin: number }[],
  breakMin: number,
): { dateKey: string; startMin: number; endMin: number }[] {
  const gap = Math.max(0, breakMin);
  return sessions.flatMap((session) => {
    const occupied = [
      { dateKey: session.dateKey, startMin: session.startMin, endMin: session.endMin },
    ];
    if (gap > 0) {
      occupied.push({
        dateKey: session.dateKey,
        startMin: Math.max(0, session.startMin - gap),
        endMin: session.startMin,
      });
      occupied.push({
        dateKey: session.dateKey,
        startMin: session.endMin,
        endMin: session.endMin + gap,
      });
    }
    return occupied;
  });
}

export function splitStudyBlock(
  startMin: number,
  endMin: number,
  blockLen: number,
  breakLen: number,
): { startMin: number; endMin: number }[] {
  const cap = Math.max(15, blockLen);
  const gap = Math.max(0, breakLen);
  const duration = endMin - startMin;
  if (duration <= cap) return duration >= 15 ? [{ startMin, endMin }] : [];
  const pieces: { startMin: number; endMin: number }[] = [];
  let start = startMin;
  let left = duration;
  while (left >= 15) {
    const take = Math.min(cap, left);
    pieces.push({ startMin: start, endMin: start + take });
    left -= take;
    start += take + gap;
  }
  return pieces;
}
