const NUDGE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export interface WingmateActionResult {
  ok: boolean;
  action?: 'nudge' | 'cheer';
  wingmateUid?: string;
  lastNudgedAtMs?: number;
  nextAvailableAtMs?: number;
  canNudge?: boolean;
  message?: string;
  error?: string;
  code?: string;
}

type NudgeState = {
  canNudge: boolean;
  lastNudgedAtMs: number | null;
  nextAvailableAtMs?: number;
};

function validTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function nonemptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function parseWingmateAction(
  payload: unknown,
  httpOk: boolean,
  action: 'nudge' | 'cheer',
  wingmateUid: string,
): WingmateActionResult {
  const data = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const ok = httpOk && data.ok === true;
  return {
    ok,
    ...(ok ? { action, wingmateUid } : {}),
    lastNudgedAtMs: validTimestamp(data.lastNudgedAtMs),
    nextAvailableAtMs: validTimestamp(data.nextAvailableAtMs) ?? validTimestamp(data.nextNudgeAtMs),
    canNudge: typeof data.canNudge === 'boolean' ? data.canNudge : undefined,
    message: ok ? nonemptyString(data.message) : undefined,
    error: ok ? undefined : nonemptyString(data.error) ?? `Could not ${action} wingmate.`,
    code: nonemptyString(data.code),
  };
}

export function canNudgeWingmate(state: NudgeState, nowMs: number): boolean {
  const lastNudge = validTimestamp(state.lastNudgedAtMs);
  const cooldownEnds = validTimestamp(state.nextAvailableAtMs) ??
    (lastNudge === undefined ? undefined : lastNudge + NUDGE_COOLDOWN_MS);
  return cooldownEnds === undefined ? state.canNudge : nowMs >= cooldownEnds;
}

export function applyWingmateNudgeResult<T extends NudgeState>(state: T, result: WingmateActionResult, nowMs: number): T {
  if (!result.ok && result.code !== 'NUDGE_COOLDOWN') return state;
  const lastNudgedAtMs = result.lastNudgedAtMs ?? (result.ok ? nowMs : state.lastNudgedAtMs);
  return {
    ...state,
    canNudge: false,
    lastNudgedAtMs,
    nextAvailableAtMs: result.nextAvailableAtMs ??
      (lastNudgedAtMs ? lastNudgedAtMs + NUDGE_COOLDOWN_MS : undefined),
  };
}

export function keepNewerWingmateCooldown<T extends NudgeState>(previous: T | undefined, incoming: T): T {
  const previousTime = validTimestamp(previous?.lastNudgedAtMs);
  const incomingTime = validTimestamp(incoming.lastNudgedAtMs);
  if (!previous || previousTime === undefined || (incomingTime !== undefined && incomingTime >= previousTime)) {
    return incoming;
  }
  return {
    ...incoming,
    lastNudgedAtMs: previousTime,
    nextAvailableAtMs: previous.nextAvailableAtMs,
    canNudge: previous.canNudge,
  };
}
