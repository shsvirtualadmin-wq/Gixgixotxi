export interface ArenaScheduleWindow {
  startAt: number | null;
  endAt: number | null;
}
export function readArenaScheduleWindow(input: unknown, now?: number):
  | { ok: true; window: ArenaScheduleWindow | null }
  | { ok: false; error: string };
