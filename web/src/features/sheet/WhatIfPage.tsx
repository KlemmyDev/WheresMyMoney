/**
 * What if: a slider for each thing the years ahead are worked out from, and net worth moving across every one of them.
 * It starts from the sheet's own figures, shown as a dashed line once something's moved, and saves nothing until it's
 * kept: on the sheet, or as goals.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { errorMessage } from "~/features/common/api";
import { Loading } from "~/features/common/brand";
import { BigNumber, Card, EmptyState } from "~/features/common/ds";
import { useIsPhone } from "~/features/common/entity";
import { money } from "~/features/common/format";
import { Chip, I, type Glyph, type Tone } from "~/features/common/icons";
import { Button, ErrorText, PageHead, cn } from "~/features/common/ui";
import {
  LOOK,
  OWED_COLOUR,
  OWNED,
  percent,
  sheetQuery,
  signed,
  tryQuery,
  yearName,
  type Kind,
  type RowTry,
  type Sheet,
  type SheetRow,
} from "~/features/sheet/api";
import { KeepPanel, Kept, type KeptAs } from "~/features/sheet/KeepPanel";
import { Slider, reach } from "~/features/sheet/Slider";
import { YearChart } from "~/features/sheet/YearChart";

export function WhatIfPage() {
  const q = useQuery(sheetQuery);
  if (q.isError) return <ErrorText>{errorMessage(q.error)}</ErrorText>;
  if (!q.data) return <Loading />;
  if (!q.data.rows.length)
    return (
      <>
        <PageHead over="From the balance sheet" title="What if" />
        <EmptyState
          g={I.rules}
          title="Nothing to try yet"
          action={
            <Link to="/" className="font-semibold text-teal no-underline">
              Start the balance sheet
            </Link>
          }
        >
          Once there&apos;s something on the sheet, drag its growth and savings here and watch the years move.
        </EmptyState>
      </>
    );
  return <Filled sheet={q.data} />;
}

/** How far a growth or interest slider goes, in basis points, and its step. */
const RATES: Record<Kind, [number, number, number]> = {
  home: [-300, 1000, 10],
  super: [-200, 1200, 10],
  bank: [0, 1000, 10],
  crypto: [-2000, 4000, 100],
  shares: [-500, 1500, 10],
  other: [-3000, 1000, 50],
  loan: [200, 1000, 1],
  debt: [0, 2500, 10],
};
const DOLLARS_500 = 50_000;

/** What can be moved on an item: only what changes a year ahead. */
function levers(sheet: Sheet, r: SheetRow) {
  const ahead = sheet.years.filter((y) => y.when === "ahead" && (!r.ended || y.year < r.ended));
  const typed = ahead.filter((y) => y.typed.includes(r.id));
  const plan = typed[typed.length - 1];
  const free = ahead.some((y) => !y.typed.includes(r.id) && (!plan || y.year > plan.year));
  const something = r.rate_bp || r.yearly || sheet.years.some((y) => y.when !== "past" && y.values[r.id]);
  // Money in the bank is mostly typed year by year, so it has one slider of its own for a bit more.
  if (!something || (r.kind === "bank" && !r.rate_bp && !r.yearly)) return null;
  const planned = plan && r.kind !== "bank" ? { year: plan.year, amount: plan.values[r.id] } : null;
  return free || planned ? { free, planned } : null;
}

function Filled({ sheet }: { sheet: Sheet }) {
  const phone = useIsPhone();
  const last = sheet.years[sheet.years.length - 1].year;
  const [chosen, setChosen] = useState(last);
  const [hover, setHover] = useState<number | null>(null);
  const [extra, setExtra] = useState(0);
  const [moved, setMoved] = useState<Record<number, RowTry>>({});
  const [keeping, setKeeping] = useState(false);
  const [kept, setKept] = useState<KeptAs | null>(null);
  const change = {
    extra,
    rows: Object.entries(moved)
      .filter(([, t]) => Object.keys(t).length)
      .map(([id, t]) => ({ id: Number(id), ...t })),
  };
  const trying = extra > 0 || change.rows.length > 0;
  // The sheet as it is, asked for too, for the year its loan is covered.
  const base = useQuery(tryQuery({ extra: 0, rows: [] }));
  const tried = useQuery({ ...tryQuery(change), enabled: trying, placeholderData: keepPreviousData });
  const now = trying && tried.data ? tried.data : base.data;
  const years = now?.years ?? sheet.years;
  const at =
    hover ??
    Math.max(
      0,
      years.findIndex((y) => y.year === chosen),
    );
  const y = years[at];
  const diff = y.net - sheet.years[at].net;
  const reset = () => {
    setExtra(0);
    setMoved({});
  };
  const set = (r: SheetRow, key: keyof RowTry, value: number, was: number) =>
    setMoved((m) => {
      const next = { ...m[r.id] };
      if (value === was) delete next[key];
      else next[key] = value;
      return { ...m, [r.id]: next };
    });

  const loan = sheet.rows.some((r) => r.kind === "loan");
  const covered = (c: number | null | undefined) =>
    c == null ? "Not in sight" : c <= sheet.this_year ? "Now" : String(c);
  const sooner = base.data?.covered != null && now?.covered != null ? base.data.covered - now.covered : 0;
  const tone = (v: number) => (!v ? "text-ink-3" : v > 0 ? "text-good" : "text-bad");
  const groups = OWNED.filter((k) => years.some((c) => c.groups[k]));
  const items = sheet.rows.flatMap((r) => {
    const l = levers(sheet, r);
    return l ? [{ r, ...l }] : [];
  });

  return (
    <>
      <PageHead over="From the balance sheet" title="What if" />
      {kept && <Kept as={kept} onUndone={() => setKept(null)} />}
      <Card lit aria-label="Net worth">
        <div className="flex flex-wrap items-end gap-x-12 gap-y-3" aria-live="polite" aria-atomic="true">
          <div>
            <div className="text-[14px] text-ink-2">Net worth, {yearName(y)}</div>
            <BigNumber>{money(y.net)}</BigNumber>
          </div>
          <div>
            <div className="text-[14px] text-ink-2">Against the sheet</div>
            <div className={cn("text-[24px] leading-9 font-semibold tracking-[-0.03em]", !!diff && "num", tone(diff))}>
              {diff ? signed(diff) : "The same"}
            </div>
          </div>
          {loan && (
            <div>
              <div className="text-[14px] text-ink-2">Savings cover the loan</div>
              <div className="text-[24px] leading-9 font-semibold tracking-[-0.03em]">
                <span className="num">{base.data ? covered(now?.covered) : "–"}</span>
                {!!sooner && (
                  <span className={cn("ml-2.5 text-[14px] font-normal tracking-normal", tone(sooner))}>
                    {Math.abs(sooner)} {Math.abs(sooner) === 1 ? "year" : "years"} {sooner > 0 ? "sooner" : "later"}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
        <YearChart
          years={years.map((c) => c.year)}
          ahead={years.map((c) => c.when === "ahead")}
          up={groups.map((k) => ({ key: k, colour: LOOK[k].colour, values: years.map((c) => c.groups[k]) }))}
          down={[{ key: "owed", colour: OWED_COLOUR, values: years.map((c) => c.debts) }]}
          line={years.map((c) => c.net)}
          faint={trying ? sheet.years.map((c) => c.net) : undefined}
          at={at}
          onHover={setHover}
          onPick={(i) => {
            setHover(null);
            setChosen(years[i].year);
          }}
          label="Net worth by year"
          describe={(i) =>
            `${yearName(years[i])}: ${money(years[i].net)}, ${signed(years[i].net - sheet.years[i].net)} against the sheet`
          }
          compact={phone}
          size={[1240, 280]}
        />
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink-3">
          {groups.map((k) => (
            <span key={k} className="inline-flex items-center gap-2">
              <i className="size-2.5 flex-none rounded-[3px]" style={{ background: LOOK[k].colour }} />
              {LOOK[k].name}
            </span>
          ))}
          <span className="inline-flex items-center gap-2">
            <i className="size-2.5 flex-none rounded-[3px]" style={{ background: OWED_COLOUR }} />
            Debts
          </span>
          <span>Line: net worth</span>
          {trying && <span>Dashed: the sheet as it is</span>}
        </div>
      </Card>

      {keeping && (
        <KeepPanel
          sheet={sheet}
          change={change}
          onClose={() => setKeeping(false)}
          onKept={(as) => {
            setKeeping(false);
            setKept(as);
            reset();
            window.scrollTo({ top: 0 });
          }}
        />
      )}

      <div className={cn("grid gap-4 md:grid-cols-2 min-[1200px]:grid-cols-3", keeping && !phone && "hidden")}>
        <Group g={I.accounts} tone="" title="Savings">
          <Slider
            label="Extra a year"
            value={extra}
            {...reach(0, 0, 5_000_000, DOLLARS_500)}
            show={money}
            onChange={setExtra}
            was={0}
          />
          <p className="m-0 text-[13px] text-ink-3">
            On top of what the sheet has{loan ? ", and set against the home loan" : ""}.
          </p>
        </Group>
        {items.map(({ r, free, planned }) => {
          const t = moved[r.id] ?? {};
          const [lo, hi, step] = RATES[r.kind];
          const after = planned ? ` after ${planned.year}` : "";
          const from = r.yearly_from && r.yearly_from > sheet.this_year + 1 ? `, from ${r.yearly_from}` : "";
          const big = planned && planned.amount >= 20_000_000 ? 500_000 : DOLLARS_500;
          return (
            <Group key={r.id} g={LOOK[r.kind].g} tone={LOOK[r.kind].tone} title={r.name}>
              {planned && (
                <Slider
                  label={`${r.owed ? "Owing" : "Worth"} in ${planned.year}`}
                  value={t.planned ?? planned.amount}
                  {...reach(planned.amount, planned.amount * 0.6, Math.max(planned.amount * 1.4, 1_000_000), big)}
                  show={money}
                  onChange={(v) => set(r, "planned", v, planned.amount)}
                  was={planned.amount}
                />
              )}
              {free && (
                <>
                  <Slider
                    label={r.owed ? "Interest rate" : `Growth a year${after}`}
                    value={t.rate_bp ?? r.rate_bp}
                    {...reach(r.rate_bp, lo, hi, step)}
                    show={percent}
                    onChange={(v) => set(r, "rate_bp", v, r.rate_bp)}
                    was={r.rate_bp}
                  />
                  {/* Nothing's added to a house, unless the sheet says so. */}
                  {(r.kind !== "home" || !!r.yearly) && (
                    <Slider
                      label={`${r.owed ? "Repaid" : "Added"} a year${from}`}
                      value={t.yearly ?? r.yearly}
                      {...reach(r.yearly, 0, Math.max(5_000_000, r.yearly * 2), 10_000)}
                      show={money}
                      onChange={(v) => set(r, "yearly", v, r.yearly)}
                      was={r.yearly}
                    />
                  )}
                </>
              )}
            </Group>
          );
        })}
      </div>
      <p className="m-0 text-[13px] text-ink-3">
        Changes start next year, and nothing is saved until you keep it. General information, not advice.
      </p>

      {/* Stays in view while the sliders further down are moved. */}
      {trying && !keeping && (
        <div className="reveal sticky bottom-[max(env(safe-area-inset-bottom),14px)] z-20 mx-auto flex w-full max-w-[520px] items-center justify-between gap-4 rounded-[20px] border border-line-2 bg-tile py-2 pr-2 pl-4 shadow-[var(--shadow-float)]">
          <div>
            <div className="text-[13px] text-ink-3">
              {y.year}: <span className="num font-semibold text-ink">{money(y.net)}</span>
            </div>
            <div className={cn("num text-[15px] font-semibold", tone(diff))}>
              {diff ? signed(diff) : "Same as the sheet"}
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={reset}>Put back</Button>
            <Button
              primary
              onClick={() => {
                setKept(null);
                setKeeping(true);
                if (!phone) window.scrollTo({ top: 0 });
              }}
            >
              Keep it
            </Button>
          </div>
        </div>
      )}
      {tried.isError && trying && <ErrorText>{errorMessage(tried.error)}</ErrorText>}
    </>
  );
}

function Group({ g, tone, title, children }: { g: Glyph; tone: Tone; title: string; children: ReactNode }) {
  return (
    <Card aria-label={title} className="gap-3">
      <div className="flex items-center gap-3">
        <Chip g={g} tone={tone} size="md" />
        <h2 className="m-0 text-[17px] leading-6 font-semibold">{title}</h2>
      </div>
      {children}
    </Card>
  );
}
