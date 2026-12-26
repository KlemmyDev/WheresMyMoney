/** The yearly balance sheet: its data, and how each kind of row looks. Money in cents. */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiSend } from "~/features/common/api";
import { editable, money } from "~/features/common/format";
import { I, type Glyph, type Tone } from "~/features/common/icons";

export type Kind = "home" | "super" | "bank" | "crypto" | "shares" | "other" | "loan" | "debt";

export type SheetRow = {
  id: number;
  name: string;
  kind: Kind;
  owed: boolean;
  /** Growth (or interest) a year: 525 is 5.25%. */
  rate_bp: number;
  /** Added (or repaid) a year, from `yearly_from` if it's set. */
  yearly: number;
  yearly_from: number | null;
  offsets: 0 | 1 | 2;
  /** The first year it's gone (sold, closed, paid off), with its past kept. */
  ended: number | null;
};

export type SheetYear = {
  year: number;
  when: "past" | "now" | "ahead";
  age: number | null;
  /** Each row's figure, by its id. */
  values: Record<string, number>;
  /** The rows whose figure was typed; the rest are worked out. */
  typed: number[];
  groups: Record<Kind, number>;
  assets: number;
  debts: number;
  net: number;
  growth: number | null;
  growth_pct: number | null;
  liquid: number;
  crypto_pct: number | null;
  offset_pct: number | null;
  effective_mortgage: number | null;
};

export type Sheet = {
  this_year: number;
  rows: SheetRow[];
  years: SheetYear[];
  /** Where things should be at the end of a year, by item id ("0" is net worth) and year. */
  goals: Record<string, Record<string, number>>;
  /** The years whose real balances have been typed. One that's come around and isn't here still holds its plan. */
  checked: number[];
  pace: {
    /** The end of this year and each after it, by item id ("0" is net worth), if money keeps moving as it has been.
     * Empty until something has a pace. */
    years: Record<string, Record<string, number>>;
    /** Bank accounts and debts: balances by day, and the move a fortnight (null until there's enough to tell). */
    items: Record<string, { fortnight: number | null; points: { date: string; amount: number }[] }>;
  };
  /** Taken off every year, newest first; each can be put back. */
  removed: { id: number; name: string; kind: Kind }[];
  /** With no rows yet: whether balances from before the sheet can start it. */
  can_start?: boolean;
};

export const sheetQuery = queryOptions({
  queryKey: ["sheet"],
  queryFn: ({ signal }) => apiGet<Sheet>("sheet", undefined, { signal }),
});

export type OffsetYear = {
  year: number;
  when: "past" | "now" | "ahead";
  loan: number;
  against: number;
  effective: number;
  /** Null for the sheet's first year. */
  interest: number | null;
  saved: number | null;
  /** What came off the loan; null when the balance was typed. */
  repaid: number | null;
};
export type Offset = {
  this_year: number;
  years: OffsetYear[];
  /** The year the loan's covered, which can be after the last one shown. */
  covered: number | null;
  /** The items that offset it. */
  against: string[];
  loan: { name: string; rate_bp: number; yearly: number } | null;
};
/** A what-if, from next year: only what's changed. */
export type OffsetTry = { extra?: number; rate_bp?: number; yearly?: number };

export const offsetQuery = (t: OffsetTry = {}) =>
  queryOptions({
    queryKey: ["sheet-offset", t],
    queryFn: ({ signal }) => apiGet<Offset>("sheet/offset", t, { signal }),
  });

/** What stopping work is worked out from. Rates are basis points; `spend` is a year, in today's money. */
export type StopPlan = { spend?: number; until: number; growth_bp: number; inflation_bp: number };
export type StopYear = {
  year: number;
  age: number;
  savings: number;
  super: number;
  debts: number;
  /** What the year's spending took, and what it couldn't find. */
  drawn: number;
  short: number;
};
/** Everything's in today's money. */
export type Stop = {
  /** What's still missing; until there's nothing, only the plan is here. */
  needs: ("sheet" | "born" | "spend")[];
  born: number | null;
  plan: StopPlan;
  saved: boolean;
  this_year: number;
  /** The most that could be spent a year, by the year work stops. */
  options: { year: number; age: number; spend: number }[];
  /** The first year that covers the spending. */
  earliest: number | null;
  /** The same at the pace money's really moving: null with no pace yet, false if it never does. */
  at_pace: number | false | null;
  /** The year stopped in for `years`. */
  year: number | null;
  years: StopYear[];
  runs_out: number | null;
  sheet_to: number;
};

export const stopQuery = (t: Partial<StopPlan> & { year?: number } = {}) =>
  queryOptions({
    queryKey: ["sheet-stop", t],
    queryFn: ({ signal }) => apiGet<Stop>("sheet/stop", t, { signal }),
  });

/** One item's what-if: only what's changed. `planned` is its last figure typed for a year ahead. */
export type RowTry = { rate_bp?: number; yearly?: number; planned?: number };
export type SheetTry = { extra: number; rows: ({ id: number } & RowTry)[] };

export const tryQuery = (t: SheetTry) =>
  queryOptions({
    queryKey: ["sheet-try", t],
    queryFn: () => apiSend<{ years: SheetYear[]; covered: number | null }>("POST", "sheet/try", t),
  });

/** What keeping a what-if as goals would set them for. `into` is the bank item the extra goes in. */
export const keepLookQuery = (t: SheetTry, into: number | null) =>
  queryOptions({
    queryKey: ["sheet-try", "goals", t, into],
    queryFn: () =>
      apiSend<{ items: string[]; first: number; last: number; replaces: number }>("POST", "sheet/keep", {
        ...t,
        into,
        as: "goals",
        look: true,
      }),
  });

/** Where something lands each year if nothing changes, given its goals so far. */
export const guideQuery = (id: number, goals: Record<string, number>) =>
  queryOptions({
    queryKey: ["sheet-guide", id, goals],
    queryFn: () => apiSend<{ years: Record<string, number> }>("POST", "sheet/goals/guide", { id, goals }),
  });

/** Every change answers with the whole sheet, worked out again. */
export function useSheetChange(onSaved?: (s: Sheet) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }: { method: "POST" | "PUT"; path: string; body?: unknown }) =>
      apiSend<Sheet>(method, path, body),
    onSuccess: (s) => {
      qc.setQueryData(sheetQuery.queryKey, s);
      // Worked out from the sheet, so it's asked for again.
      qc.removeQueries({ queryKey: ["sheet-offset"] });
      qc.removeQueries({ queryKey: ["sheet-try"] });
      qc.removeQueries({ queryKey: ["sheet-guide"] });
      qc.removeQueries({ queryKey: ["sheet-stop"] });
      onSaved?.(s);
    },
  });
}

export const LOOK: Record<Kind, { name: string; colour: string; g: Glyph; tone: Tone }> = {
  home: { name: "Home", colour: "var(--color-offset-fill)", g: I.loan, tone: "offset" },
  super: { name: "Super", colour: "var(--color-savings-fill)", g: I.retire, tone: "savings" },
  bank: { name: "Bank and cash", colour: "light-dark(#7a5cd6, #a78bfa)", g: I.accounts, tone: "" },
  crypto: { name: "Crypto", colour: "var(--color-bills-fill)", g: I.gem, tone: "bills" },
  shares: { name: "Shares", colour: "var(--color-invest)", g: I.invest, tone: "invest" },
  other: { name: "Other things", colour: "var(--color-ink-3)", g: I.car, tone: "neutral" },
  loan: { name: "Home loan", colour: "var(--color-spending-fill)", g: I.loan, tone: "spending" },
  debt: { name: "Other debts", colour: "var(--color-spending-fill)", g: I.list, tone: "spending" },
};
export const OWNED: Kind[] = ["home", "super", "bank", "crypto", "shares", "other"];
export const OWED: Kind[] = ["loan", "debt"];
export const OWED_COLOUR = LOOK.loan.colour;

/** A group's name: the row's own when it's the only one of its kind (Bitcoin, not Crypto). */
export function groupName(sheet: Sheet, kind: Kind): string {
  const rows = sheet.rows.filter((r) => r.kind === kind);
  return rows.length === 1 && kind !== "bank" ? rows[0].name : LOOK[kind].name;
}

/** 500,000, or 1,234.50 when there are cents. */
export const plain = (c: number) => editable(c).replace(/\.00$/, "");

/** "5.25" or "5.25%" as basis points; null if it isn't a rate. */
export function parseRate(text: string): number | null {
  const t = text.replace(/[%\s]/g, "").replace(/^−/, "-");
  return /^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t) ? Math.round(Number(t) * 100) : null;
}

/** 525 basis points as 5.25%, or 21.0%. */
export const percent = (bp: number) => `${(bp / 100).toFixed(bp % 10 ? 2 : 1).replace("-", "−")}%`;

export const signed = (c: number) => money(c, { sign: true });

/** $950k or $1.20m, for a small space. */
export function short(c: number): string {
  const d = Math.abs(c) / 100;
  const s = c <= -50 ? "−$" : "$";
  if (d >= 999_500) return `${s}${(d / 1e6).toFixed(2)}m`;
  return d >= 1000 ? `${s}${Math.round(d / 1000)}k` : `${s}${Math.round(d)}`;
}

/** 2027 (projected). */
export const yearName = (y: SheetYear) =>
  `${y.year}${y.when === "now" ? " (now)" : y.when === "ahead" ? " (projected)" : ""}`;
