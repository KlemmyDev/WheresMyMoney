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

/** One year of a measure against its goal. `by` is how far past the goal it is: less is better for a debt. */
export function against(sheet: Sheet, m: Pick<Measure, "id" | "owed">, y: SheetYear) {
  const goal = goalOf(sheet, m, y.year);
  const value = valueOf(m, y);
  const row = sheet.rows.find((r) => r.id === m.id);
  const known = y.typed.includes(m.id) || !row || (!!row.ended && y.year >= row.ended);
  const actual = y.when !== "ahead" && sheet.checked.includes(y.year) && known;
  const by = goal == null ? null : dollar(m.owed ? goal - value : value - goal) || 0;
  return { goal, value, actual, by };
}

export const tone = (by: number | null) => (by == null ? "text-ink-3" : by < 0 ? "text-bad" : "text-good");

export const gap = (by: number) => (by ? `${money(Math.abs(by))} ${by > 0 ? "ahead" : "behind"}` : "Right on it");
