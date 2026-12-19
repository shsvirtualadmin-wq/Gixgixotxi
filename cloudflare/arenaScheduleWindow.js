/** Validate the optional scheduling payload before persisting a test or questions. */
export function readArenaScheduleWindow(input, now = Date.now()) {
  if (input === undefined) return { ok: true, window: null };
  const validMs = (value) => value === null ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8.64e15);
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !validMs(input.startAt) || !validMs(input.endAt)) {
    return { ok: false, error: 'Enter a valid opening and closing date and time (PKT).' };
  }
  const { startAt, endAt } = input;
  if (startAt !== null && endAt !== null && endAt <= startAt) {
    return { ok: false, error: 'Closing time must be after the opening time.' };
  }
  if (endAt !== null && endAt <= now) {
    return { ok: false, error: 'Choose a closing time in the future, or use End now.' };
  }
  return { ok: true, window: { startAt, endAt } };
}
