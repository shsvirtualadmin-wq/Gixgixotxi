// All dates are fixed in Pakistan Standard Time. No timer starts from the browser clock.
export const WEEK_COUNT = 53;
export const START_MS = Date.UTC(2026,11,28,15);
export const END_MS = Date.UTC(2027,11,28,18,59);
const DAY = 86400000;
export function weeklyArenaWindow(week) {
  if (!Number.isInteger(week)||week<1||week>WEEK_COUNT) return null;
  const startAt = START_MS+(week-1)*7*DAY;
  return {startAt,endAt:Math.min(startAt+6*DAY+239*60000,END_MS),date:new Date(startAt).toISOString().slice(0,10)};
}
export function nextArenaWeek(now=Date.now()) {
  return Math.min(WEEK_COUNT,Math.max(1,Math.floor((now-START_MS)/(7*DAY))+1));
}
