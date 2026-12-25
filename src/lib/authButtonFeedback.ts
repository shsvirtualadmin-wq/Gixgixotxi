// UI-only minimum feedback interval. Authentication and OTP verification must
// always complete normally; this timer is never an authentication condition.
export const AUTH_BUTTON_FEEDBACK_MS = 500;

export function remainingAuthFeedbackMs(startedAt: number, now: number, minimum = AUTH_BUTTON_FEEDBACK_MS): number {
  return Math.max(0, minimum - Math.max(0, now - startedAt));
}

export async function finishAuthButtonFeedback(startedAt: number): Promise<void> {
  const remaining = remainingAuthFeedbackMs(startedAt, performance.now());
  if (remaining > 0) await new Promise<void>(resolve => setTimeout(resolve, remaining));
}
