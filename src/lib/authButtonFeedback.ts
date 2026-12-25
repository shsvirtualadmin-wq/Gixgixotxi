// UI-only feedback intervals. Authentication and OTP checks remain independent.
export const AUTH_BUTTON_FEEDBACK_MS = 850;
export const GOOGLE_POST_AUTH_FEEDBACK_MS = 700;

export function remainingAuthFeedbackMs(startedAt: number, now: number, minimum = AUTH_BUTTON_FEEDBACK_MS): number {
  return Math.max(0, minimum - Math.max(0, now - startedAt));
}

export async function finishAuthButtonFeedback(startedAt: number, minimum = AUTH_BUTTON_FEEDBACK_MS): Promise<void> {
  const remaining = remainingAuthFeedbackMs(startedAt, performance.now(), minimum);
  if (remaining > 0) await new Promise<void>(resolve => setTimeout(resolve, remaining));
}

// The normal tap shows feedback before opening the Google chooser. If the
// browser has lost transient activation, require a fresh tap (rather than
// blindly opening a blocked window); explicitly retry without artificial delay.
export function canLaunchGoogleAfterFeedback(hadActivation: boolean | undefined, hasActivation: boolean | undefined): boolean {
  return hadActivation !== true || hasActivation !== false;
}
