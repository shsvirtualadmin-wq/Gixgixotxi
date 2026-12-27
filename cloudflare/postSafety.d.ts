export const POST_QUOTA_PREDICATE: string;
export const POST_QUOTA_COUNTER_SQL: string;
export function postQuotaBinds(uid: string, window: {dateKey: string; windowStartMs: number; resetAtMs: number}, limit: number): {predicate: Array<string|number>; counter: Array<string|number>};
