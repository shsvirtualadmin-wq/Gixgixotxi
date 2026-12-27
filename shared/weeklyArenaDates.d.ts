export const WEEK_COUNT: number;
export const START_MS: number;
export const END_MS: number;
export function weeklyArenaWindow(week:number):{startAt:number;endAt:number;date:string}|null;
export function nextArenaWeek(now?:number):number;
