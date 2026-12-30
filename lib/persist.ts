import type { AppState } from "./types";
import { WALL_BACKUP_KEY } from "./wallClock";

export const STORAGE_KEY = "stride-student-planner-v2";
export const SYNC_CHANNEL = "stride-student-planner-sync";
export { WALL_BACKUP_KEY };

export const OFFLINE_BANNER = "You're offline. Changes are saved on this device.";
export const OFFLINE_LEO_MESSAGE = "Leo's voice needs internet.";
export const SAVE_FAIL_MESSAGE = "Couldn't save. Your changes are still here.";

export function readStoredRaw(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function parseStoredState(raw: string | null): AppState | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AppState;
  } catch {
    return null;
  }
}

export function writeBackup(raw: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(WALL_BACKUP_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

export function writeStoredState(state: AppState): { ok: true } | { ok: false; message: string } {
  if (typeof window === "undefined") {
    return { ok: false, message: SAVE_FAIL_MESSAGE };
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch {
    return { ok: false, message: SAVE_FAIL_MESSAGE };
  }
}

export function storedEquals(state: AppState, raw: string | null): boolean {
  if (!raw) return false;
  try {
    return raw === JSON.stringify(state);
  } catch {
    return false;
  }
}
