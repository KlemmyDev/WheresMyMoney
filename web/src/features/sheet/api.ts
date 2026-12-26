/** The yearly balance sheet: its data, and how each kind of row looks. Money in cents. */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiSend } from "~/features/common/api";
import { money } from "~/features/common/format";
import { I, type Glyph, type Tone } from "~/features/common/icons";

export type Kind = "home" | "super" | "bank" | "crypto" | "shares" | "other" | "loan" | "debt";

export type SheetRow = {
  id: number;
  name: string;
  kind: Kind;
  owed: boolean;
  /** Growth (or interest) a year: 604 is 6.04%. */
  rate_bp: number;
  /** Added (or repaid) a year, from `yearly_from` if it's set. */
  yearly: number;
  yearly_from: number | null;
  offsets: 0 | 1 | 2;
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

export type Sheet = { this_year: number; rows: SheetRow[]; years: SheetYear[] };

export const sheetQuery = queryOptions({
  queryKey: ["sheet"],
  queryFn: ({ signal }) => apiGet<Sheet>("sheet", undefined, { signal }),
});

/** Every change answers with the whole sheet, worked out again. */
export function useSheetChange(onSaved?: (s: Sheet) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }: { method: "POST" | "PUT"; path: string; body?: unknown }) =>
      apiSend<Sheet>(method, path, body),
    onSuccess: (s) => {
      qc.setQueryData(sheetQuery.queryKey, s);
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
export const OWED_COLOUR = LOOK.loan.colour;

/** A group's name: the row's own when it's the only one of its kind (Bitcoin, not Crypto). */
export function groupName(sheet: Sheet, kind: Kind): string {
  const rows = sheet.rows.filter((r) => r.kind === kind);
  return rows.length === 1 && kind !== "bank" ? rows[0].name : LOOK[kind].name;
}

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
