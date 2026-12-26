/** A goal against its year: shared by the Goals page and the balance sheet. */
import { money } from "~/features/common/format";
import type { Sheet, SheetYear } from "~/features/sheet/api";

/** Something that can have goals: net worth (0) or an item. */
export type Measure = { id: number; name: string; owed: boolean; colour: string };

export const valueOf = (m: Pick<Measure, "id" | "owed">, y: SheetYear) => (m.id ? (y.values[m.id] ?? 0) : y.net);
/** To the dollar: a goal copied from the sheet doesn't need its cents. */
export const dollar = (c: number) => Math.round(c / 100) * 100;
export const goalOf = (sheet: Sheet, m: Pick<Measure, "id" | "owed">, year: number): number | null =>
  sheet.goals[m.id]?.[year] ?? null;

/** Where a measure ends a year at the pace it's really moving, if that says something the sheet doesn't. */
export function paceOf(sheet: Sheet, id: number, y: SheetYear): number | null {
  const at = y.when === "past" ? undefined : sheet.pace.years[y.year]?.[id];
  if (at == null) return null;
  const own = !id || sheet.pace.items[id]?.fortnight != null;
  return own || Math.abs(at - (y.values[id] ?? 0)) >= 100 ? at : null;
}

/**
 * One year of a measure against its goal. `by` is how far past the goal it is: less is better for a debt. A year that
 * isn't over is judged by the pace money is really moving at, once there is one, and by the sheet's figure until then.
 */
export function against(sheet: Sheet, m: Pick<Measure, "id" | "owed">, y: SheetYear) {
  const goal = goalOf(sheet, m, y.year);
  const value = valueOf(m, y);
  const row = sheet.rows.find((r) => r.id === m.id);
  const known = y.typed.includes(m.id) || !row || (!!row.ended && y.year >= row.ended);
  const actual = y.when !== "ahead" && sheet.checked.includes(y.year) && known;
  const pace = paceOf(sheet, m.id, y);
  const end = pace ?? value;
  const by = goal == null ? null : dollar(m.owed ? goal - end : end - goal) || 0;
  return { goal, value, actual, pace, by };
}

export const tone = (by: number | null) => (by == null ? "text-ink-3" : by < 0 ? "text-bad" : "text-good");

export const gap = (by: number) => (by ? `${money(Math.abs(by))} ${by > 0 ? "ahead" : "behind"}` : "Right on it");
