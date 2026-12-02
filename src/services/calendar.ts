/** Working-day arithmetic (Mon-Fri) on ISO date strings, done in UTC to avoid timezone bugs. Pure functions. */
import type { ISODate } from "../models/schemas.js";

const parse = (s: ISODate) => new Date(`${s}T00:00:00Z`);
const fmt = (d: Date): ISODate => d.toISOString().slice(0, 10);

export const today = (): ISODate => fmt(new Date());
export const addDays = (s: ISODate, n: number): ISODate => {
  const d = parse(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
};
export const isWorkday = (s: ISODate): boolean => {
  const w = parse(s).getUTCDay();
  return w !== 0 && w !== 6;
};
export const nextWorkday = (s: ISODate): ISODate => {
  while (!isWorkday(s)) s = addDays(s, 1);
  return s;
};
/** Move forward n working days from s (s should itself be a workday). */
export const addWorkdays = (s: ISODate, n: number): ISODate => {
  while (n > 0) {
    s = addDays(s, 1);
    if (isWorkday(s)) n--;
  }
  return s;
};
/** Working days in [start, end] inclusive. */
export const countWorkdays = (start: ISODate, end: ISODate): number => {
  if (end < start) return 0;
  let n = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) if (isWorkday(d)) n++;
  return n;
};
export const maxDate = (a: ISODate, b: ISODate) => (a > b ? a : b);
