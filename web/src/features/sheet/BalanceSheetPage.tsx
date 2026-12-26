/**
 * The balance sheet: every year side by side, as a chart over the whole table. Hovering or choosing a year moves the
 * figures; choosing a row (or a key) shows that row alone, with its goals. A phone gets one year at a time instead of
 * the table.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useRef, useState, type ReactNode } from "react";
import { errorMessage } from "~/features/common/api";
import { Loading } from "~/features/common/brand";
import { BigNumber, Card, EmptyState } from "~/features/common/ds";
import { QuietButton, useIsPhone } from "~/features/common/entity";
import { money, pct } from "~/features/common/format";
import { Duo, I } from "~/features/common/icons";
import { Button, ErrorText, PageHead, cn } from "~/features/common/ui";
import { AssumePanel } from "~/features/sheet/AssumePanel";
import {
  LOOK,
  OWED_COLOUR,
  OWNED,
  groupName,
  sheetQuery,
  short,
  signed,
  useSheetChange,
  yearName,
  type Kind,
  type Sheet,
  type SheetYear,
} from "~/features/sheet/api";
import { against, gap, paceOf, tone } from "~/features/sheet/goals";
import { ItemPanel, Removed, type ItemOpen } from "~/features/sheet/ItemPanel";
import { YearChart, type Series } from "~/features/sheet/YearChart";
import { YearStep } from "~/features/sheet/YearStep";

export function BalanceSheetPage() {
  const q = useQuery(sheetQuery);
  if (q.isError) return <ErrorText>{errorMessage(q.error)}</ErrorText>;
  if (!q.data) return <Loading />;
  return q.data.rows.length ? <Filled sheet={q.data} /> : <NoSheet sheet={q.data} />;
}

function UpdateLink() {
  return (
    <Link
      to="/update"
      className="press btn-primary inline-flex min-h-[42px] items-center justify-center rounded-xl px-4 text-[14px] font-semibold no-underline"
    >
      Update balances
    </Link>
  );
}

/** A figure the chart can show alone: its name, its value in a year, its colour, and whose goals it has (0: net worth). */
type Pick = { name: string; of: (y: SheetYear) => number; colour?: string; owed?: boolean; goals?: number };

function picks(sheet: Sheet): Record<string, Pick> {
  const out: Record<string, Pick> = {
    net: { name: "Net worth", of: (y) => y.net, goals: 0 },
    assets: { name: "Everything we own", of: (y) => y.assets },
    debts: { name: "Everything we owe", of: (y) => y.debts, colour: OWED_COLOUR, owed: true },
    liquid: { name: "Liquid", of: (y) => y.liquid, colour: LOOK.bank.colour },
  };
  for (const k of OWNED) {
    // A group of one is that item, so it has its goals.
    const only = sheet.rows.filter((r) => r.kind === k);
    out[k] = {
      name: groupName(sheet, k),
      of: (y) => y.groups[k],
      colour: LOOK[k].colour,
      goals: only.length === 1 ? only[0].id : undefined,
    };
  }
  for (const r of sheet.rows)
    out[`row-${r.id}`] = {
      name: r.name,
      of: (y) => y.values[r.id],
      colour: LOOK[r.kind].colour,
      owed: r.owed,
      goals: r.id,
    };
  return out;
}

/** Each year of an item (or net worth, 0) against its goals; null when it has none. */
function goalsFor(sheet: Sheet, id: number | undefined, owed = false) {
  if (id == null) return null;
  const all = sheet.years.map((y) => against(sheet, { id, owed }, y));
  return all.some((g) => g.goal != null) ? all : null;
}

function Filled({ sheet }: { sheet: Sheet }) {
  const { years } = sheet;
  const phone = useIsPhone();
  const now = Math.max(
    0,
    years.findIndex((y) => y.when === "now"),
  );
  const [chosen, setChosen] = useState(sheet.this_year);
  const [hover, setHover] = useState<number | null>(null);
  const [row, setRow] = useState("net");
  const [assuming, setAssuming] = useState(false);
  const [item, setItem] = useState<ItemOpen>(null);
  const openItem = (o: ItemOpen) => {
    setAssuming(false);
    setItem(o);
    // The panel opens at the top of the page, over the chart; the table's buttons can be a long way below it.
    if (!phone) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const found = years.findIndex((y) => y.year === chosen);
  const sel = found < 0 ? now : found;
  const at = hover != null && hover < years.length ? hover : sel;
  const y = years[at];
  const before = at ? years[at - 1] : null;
  const all = picks(sheet);
  const pick = all[row] ?? all.net;
  const value = pick.of(y);
  const delta = before ? value - pick.of(before) : null;
  const choose = (key: string) => setRow((r) => (r === key ? "net" : key));

  const goals = goalsFor(sheet, pick.goals, pick.owed);
  const goal = goals?.[at];
  // Kept for a year without one, so the chart stays put while hovering.
  const goalText = goal && (
    <div className="text-ink-2">
      {goal.by == null ? (
        <span className="text-ink-3">No goal for {y.year}</span>
      ) : (
        <>
          Goal <span className="num">{money(goal.goal!)}</span>
          <span className="text-ink-3"> · </span>
          <span className={tone(goal.by)}>
            {gap(goal.by)}
            {goal.pace != null && " at your pace"}
          </span>
        </>
      )}
    </div>
  );

  // Where it's really heading, joined on from now.
  const paces = pick.goals == null ? [] : years.map((c) => paceOf(sheet, pick.goals!, c));
  const paced = paces.some((v) => v != null);

  const groups = OWNED.filter((k) => years.some((c) => c.groups[k]));
  const series = (k: Kind): Series => ({ key: k, colour: LOOK[k].colour, values: years.map((c) => c.groups[k]) });
  const owed: Series = { key: "owed", colour: OWED_COLOUR, values: years.map((c) => c.debts) };
  const alone = pick.colour ? [{ key: "alone", colour: pick.colour, values: years.map(pick.of) }] : null;
  const chart = (
    <YearChart
      years={years.map((c) => c.year)}
      ahead={years.map((c) => c.when === "ahead")}
      up={alone ?? groups.map(series)}
      down={alone ? [] : [owed]}
      line={alone ? undefined : years.map(pick.of)}
      // Over the whole stack a mark gets lost, so there only the strip below shows the goals.
      marks={alone ? goals?.map((g) => g.goal) : undefined}
      gaps={goals?.map((g) => g.by)}
      faint={paced ? paces.map((v, i) => (i === now - 1 ? pick.of(years[i]) : v)) : undefined}
      at={at}
      onHover={setHover}
      onPick={(i) => {
        setHover(null);
        setChosen(years[i].year);
      }}
      label={`${pick.name} by year`}
      describe={(i) => {
        const g = goals?.[i];
        const heading = paces[i] == null ? "" : `, ${money(paces[i])} at your pace`;
        const said = g?.by == null ? "" : `, goal ${money(g.goal!)}, ${gap(g.by)}`;
        return `${yearName(years[i])}: ${pick.name} ${money(pick.of(years[i]))}${heading}${said}`;
      }}
      compact={phone}
    />
  );
  const deltaText = delta == null || !before ? "The first year on the sheet" : `${signed(delta)} on ${before.year}`;
  const deltaColour = !delta ? "text-ink-3" : delta > 0 !== !!pick.owed ? "text-good" : "text-bad";
  const step = (to: number) => (to >= 0 && to < years.length ? () => setChosen(years[to].year) : undefined);
  const crypto = groupName(sheet, "crypto");

  return (
    <>
      <PageHead
        over="What we own and owe"
        title="Balance sheet"
        actions={
          <>
            {!phone && <Button onClick={() => openItem("own")}>Add an item</Button>}
            <Button
              onClick={() => {
                setItem(null);
                setAssuming(!assuming);
              }}
            >
              What we assume
            </Button>
            <UpdateLink />
          </>
        }
      />
      <AssumePanel key={sheet.years.length} sheet={sheet} open={assuming} onClose={() => setAssuming(false)} />
      <ItemPanel sheet={sheet} open={item} onClose={() => setItem(null)} />

      {phone ? (
        <>
          <YearStep onBack={step(at - 1)} onNext={step(at + 1)}>
            <div aria-live="polite" aria-atomic="true">
              <div className="text-[13px] text-ink-3">
                {pick.name}, {yearName(y)}
              </div>
              <div className="text-[32px] leading-[38px] font-semibold tracking-[-0.045em] tabular-nums">
                {money(value)}
              </div>
              <div className={cn("text-[13px]", deltaColour)}>{deltaText}</div>
              {goalText && <div className="text-[13px]">{goalText}</div>}
            </div>
          </YearStep>
          <Card className="p-3 sm:p-3">{chart}</Card>
          <YearList sheet={sheet} y={y} before={before} row={row} choose={choose} edit={openItem} />
        </>
      ) : (
        <Card lit aria-label="Chart">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3.5">
            <div aria-live="polite" aria-atomic="true">
              <div className="text-[14px] text-ink-2">
                {pick.name}, {yearName(y)}
              </div>
              <BigNumber>{money(value)}</BigNumber>
              <div className={cn("text-[14px]", deltaColour)}>{deltaText}</div>
              {goalText && <div className="text-[14px]">{goalText}</div>}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {groups.map((k) => (
                <Key
                  key={k}
                  name={groupName(sheet, k)}
                  value={short(y.groups[k])}
                  colour={LOOK[k].colour}
                  on={row === k}
                  onClick={() => choose(k)}
                />
              ))}
              <Key
                name="Debts"
                value={short(-y.debts)}
                colour={OWED_COLOUR}
                on={row === "debts"}
                onClick={() => choose("debts")}
              />
            </div>
          </div>
          {chart}
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink-3">
            <span>Solid: up to now</span>
            <span>Hatched: projected</span>
            {!alone && <span>Line: {pick.name.toLowerCase()}</span>}
            {paced && (
              <span className="inline-flex items-center gap-2">
                <i className="w-5 flex-none border-t-2 border-dashed border-ink-2" />
                Where your pace is taking it
              </span>
            )}
            {goals && (
              <>
                {alone && (
                  <span className="inline-flex items-center gap-2">
                    <i className="h-1 w-5 flex-none rounded-full bg-ink" />
                    Goal
                  </span>
                )}
                <span className="inline-flex items-center gap-2">
                  <i className="w-5 flex-none border-t border-dashed border-ink-3" />
                  {pick.name} goal: above it is ahead, below is behind
                </span>
              </>
            )}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Liquid" year={y.year} value={money(y.liquid)} note="Bank, crypto and shares" />
        <Tile label="Offset" year={y.year} value={pct(y.offset_pct)} note="Of the home loan" />
        <Tile
          label="Effective mortgage"
          year={y.year}
          value={
            y.effective_mortgage == null ? "—" : y.effective_mortgage > 0 ? money(y.effective_mortgage) : "Covered"
          }
          note={
            y.effective_mortgage != null && y.effective_mortgage < 0
              ? `${money(-y.effective_mortgage)} more than the loan`
              : "Loan less what offsets it"
          }
        />
        <Tile label={crypto} year={y.year} value={pct(y.crypto_pct)} note="Of net worth" />
      </div>

      {!phone && (
        <Table sheet={sheet} at={at} sel={sel} row={row} choose={choose} pickYear={setChosen} edit={openItem} />
      )}
      <Removed sheet={sheet} />
    </>
  );
}

function Key({
  name,
  value,
  colour,
  on,
  onClick,
}: {
  name: string;
  value: string;
  colour: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "press flex min-h-12 cursor-pointer items-center gap-2.5 rounded-[14px] border px-3 text-left text-ink",
        on ? "border-teal bg-teal/15" : "border-line bg-tile-2 hover:border-line-2",
      )}
    >
      <i className="size-2.5 flex-none rounded-[3px]" style={{ background: colour }} />
      <span>
        <span className="block text-[12px] leading-4 text-ink-2">{name}</span>
        <span className="num block text-[14px] leading-[18px] font-semibold">{value}</span>
      </span>
    </button>
  );
}

function Tile({ label, year, value, note }: { label: string; year: number; value: string; note: string }) {
  return (
    <Card as="div" className="gap-0.5 p-3.5 sm:p-[18px]">
      <div className="text-[13px] text-ink-3">
        {label}
        {/* A phone names the year once, at the top. */}
        <span className="hidden sm:inline">, {year}</span>
      </div>
      <div className="num text-[18px] font-semibold tracking-[-0.03em] sm:text-[24px]">{value}</div>
      <div className="text-[13px] text-ink-3">{note}</div>
    </Card>
  );
}

/** A phone's year: every row, and how much it moved. Choosing one offers to change it. */
function YearList({
  sheet,
  y,
  before,
  row,
  choose,
  edit,
}: {
  sheet: Sheet;
  y: SheetYear;
  before: SheetYear | null;
  row: string;
  choose: (key: string) => void;
  edit: (o: ItemOpen) => void;
}) {
  const all = picks(sheet);
  const has = (owed: boolean) => sheet.rows.filter((r) => r.owed === owed).map((r) => `row-${r.id}`);
  const chosen = sheet.rows.find((r) => `row-${r.id}` === row);
  const keys = [...has(false), "assets", ...has(true), "debts"];
  return (
    <Card className="gap-0 px-3.5 py-1">
      {keys.map((key) => {
        const p = all[key];
        const v = p.of(y);
        const moved = before ? v - p.of(before) : 0;
        const total = key === "assets" || key === "debts";
        const g = p.goals == null ? null : against(sheet, { id: p.goals, owed: !!p.owed }, y);
        const line = (
          <button
            key={key}
            type="button"
            aria-pressed={row === key}
            onClick={() => choose(key)}
            className={cn(
              "flex min-h-11 w-full cursor-pointer items-center gap-2.5 border-0 border-b border-line bg-transparent p-0 text-left text-[14px] text-ink last:border-b-0",
              (total || row === key) && "font-semibold",
              row === key && "text-teal",
            )}
          >
            <i className="size-2.5 flex-none rounded-[3px]" style={{ background: total ? "transparent" : p.colour }} />
            <span className="min-w-0 flex-1 py-1">
              {p.name}
              {g?.by != null && (
                <span className={cn("block text-[12px] leading-4 font-normal", tone(g.by))}>
                  {g.by ? gap(g.by) : "Right on its goal"}
                </span>
              )}
            </span>
            <span className="num">{money(p.owed && v ? -v : v)}</span>
            <span
              className={cn(
                "num w-[58px] flex-none text-right text-[12px] font-normal",
                moved > 0 !== !!p.owed ? "text-good" : "text-bad",
              )}
            >
              {moved ? `${moved > 0 ? "+" : ""}${short(moved)}` : ""}
            </span>
          </button>
        );
        if (row !== key || !chosen) return line;
        return (
          <div key={key} className="border-b border-line [&>button]:border-b-0">
            {line}
            <div className="flex justify-end">
              <QuietButton onClick={() => edit(chosen.id)}>Change or remove</QuietButton>
            </div>
          </div>
        );
      })}
      <div className="flex justify-center">
        <QuietButton onClick={() => edit("own")}>Add an item</QuietButton>
      </div>
    </Card>
  );
}

type Line = {
  name: string;
  /** Tells apart lines with the same name. */
  key?: string;
  /** Chosen with this key; lines without one can't be charted. */
  pick?: string;
  /** The item it is, if it can be changed. */
  id?: number;
  colour?: string;
  strong?: boolean;
  /** A line about the one above it. */
  under?: boolean;
  cell: (y: SheetYear) => ReactNode;
  tone?: (y: SheetYear) => string;
  /** The year against its goal, which colours its cell. */
  goal?: (y: SheetYear) => { goal: number | null; pace: number | null; by: number | null };
};

const ICON =
  "press inline-flex size-7 flex-none cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-ink-3 hover:bg-raised hover:text-ink [&_svg]:size-4";
const PENCIL = { b: "M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5z" };

/** A cell against its goal: washed green with a line along the top when it's there or ahead, red and underlined if not. */
function Wash({ by, said }: { by: number; said?: string }) {
  return (
    <>
      <i
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0.5 inset-y-[3px] rounded-[5px]",
          by < 0 ? "border-b-2 border-bad bg-bad/15" : "border-t-2 border-good bg-good/15",
        )}
      />
      {said && <span className="sr-only">. {said}</span>}
    </>
  );
}

/** The spreadsheet itself: a column a year. The row names stay put while the years scroll. */
function Table({
  sheet,
  at,
  sel,
  row,
  choose,
  pickYear,
  edit,
}: {
  sheet: Sheet;
  at: number;
  sel: number;
  row: string;
  choose: (key: string) => void;
  pickYear: (year: number) => void;
  edit: (o: ItemOpen) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const figure = (v: number | null) => (v ? money(v) : "–");
  const goalLines = (id: number, of: string, owed = false): Line[] => {
    const all = goalsFor(sheet, id, owed);
    if (!all) return [];
    const by = (y: SheetYear) => all[sheet.years.indexOf(y)];
    return [
      {
        name: "Goal",
        key: `${of} goal`,
        under: true,
        cell: (y) => {
          const { goal } = by(y);
          return goal == null ? "–" : money(owed && goal ? -goal : goal);
        },
      },
      ...(sheet.years.some((y) => by(y).pace != null)
        ? [
            {
              name: "At your pace",
              key: `${of} pace`,
              under: true,
              cell: (y: SheetYear) => {
                const { pace } = by(y);
                return pace == null ? "–" : money(owed && pace ? -pace : pace);
              },
            },
          ]
        : []),
      {
        name: "Ahead or behind",
        key: `${of} gap`,
        under: true,
        cell: (y) => {
          const g = by(y).by;
          return g == null ? "–" : g ? signed(g) : "On it";
        },
        tone: (y) => tone(by(y).by),
      },
    ];
  };
  // Net worth's goals are always there; an item's open beneath it when it's chosen.
  const rows = (owed: boolean): Line[] =>
    sheet.rows
      .filter((r) => r.owed === owed)
      .flatMap((r) => [
        {
          name: r.name,
          pick: `row-${r.id}`,
          id: r.id,
          colour: LOOK[r.kind].colour,
          cell: (y: SheetYear) => figure(owed ? -y.values[r.id] : y.values[r.id]),
          goal: (y: SheetYear) => against(sheet, { id: r.id, owed }, y),
        },
        ...(row === `row-${r.id}` ? goalLines(r.id, r.name, owed) : []),
      ]);
  const grew = (y: SheetYear) => (!y.growth ? "" : y.growth > 0 ? "text-good" : "text-bad");
  const crypto = groupName(sheet, "crypto");
  const aged = sheet.years.some((y) => y.age != null);
  const parts: { title: string; add?: "own" | "owe"; lines: Line[] }[] = [
    {
      title: "Assets",
      add: "own",
      lines: [...rows(false), { name: "Total assets", pick: "assets", strong: true, cell: (y) => figure(y.assets) }],
    },
    {
      title: "Debts",
      add: "owe",
      lines: [...rows(true), { name: "Total debts", pick: "debts", strong: true, cell: (y) => figure(-y.debts) }],
    },
    {
      title: "Summary",
      lines: [
        { name: "Net worth", pick: "net", strong: true, cell: (y) => figure(y.net) },
        ...goalLines(0, "Net worth"),
        { name: "Growth $", cell: (y) => figure(y.growth), tone: grew },
        {
          name: "Growth %",
          cell: (y) => (y.growth_pct == null ? "–" : pct(y.growth_pct).replace("-", "−")),
          tone: grew,
        },
        { name: "Liquid", pick: "liquid", cell: (y) => figure(y.liquid) },
        { name: `${crypto} %`, cell: (y) => (y.crypto_pct == null ? "–" : pct(y.crypto_pct)) },
        { name: "Offset %", cell: (y) => (y.offset_pct == null ? "–" : pct(y.offset_pct)) },
        {
          name: "Effective mortgage",
          // Shown as a debt is: money owed is below nothing.
          cell: (y) => figure(y.effective_mortgage == null ? null : -y.effective_mortgage),
        },
        ...(aged ? [{ name: "Age", cell: (y: SheetYear) => y.age ?? "–" }] : []),
      ],
    },
  ];
  const lit = "bg-teal/12";
  const marked = sheet.rows.some((r) => sheet.goals[r.id]);
  return (
    <Card aria-label="Every year" className="px-3 pt-2 pb-3.5 sm:px-3 sm:pt-2 sm:pb-3.5">
      <div ref={box} className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-[12.5px]">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 border-b border-line bg-tile px-2 text-left font-normal text-ink-3"
              >
                Year
              </th>
              {sheet.years.map((y, i) => (
                <th key={y.year} scope="col" className={cn("border-b border-line p-0", i === at && lit)}>
                  <button
                    type="button"
                    aria-pressed={i === sel}
                    onClick={() => pickYear(y.year)}
                    className={cn(
                      "num min-h-11 w-full cursor-pointer border-0 bg-transparent px-2 text-right font-semibold hover:bg-raised",
                      y.when === "now" ? "text-teal" : "text-ink",
                    )}
                  >
                    {y.year}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          {parts.map((part) => (
            <tbody key={part.title}>
              <tr>
                <th
                  scope="rowgroup"
                  className="sticky left-0 z-10 h-9 border-b border-line bg-tile px-2 text-left text-[13.5px] font-semibold text-teal"
                >
                  <span className="flex items-center justify-between gap-3">
                    {part.title}
                    {part.add && (
                      <button
                        type="button"
                        aria-label={part.add === "own" ? "Add something we own" : "Add something we owe"}
                        onClick={() => edit(part.add!)}
                        className={ICON}
                      >
                        <Duo g={I.plus} strokeWidth={2} />
                      </button>
                    )}
                  </span>
                </th>
                {sheet.years.map((y, i) => (
                  <td key={y.year} className={cn("border-b border-line", i === at && lit)} />
                ))}
              </tr>
              {part.lines.map((l) => {
                const on = !!l.pick && l.pick === row;
                const name = (
                  <>
                    <i
                      className="size-[9px] flex-none rounded-[3px]"
                      style={{ background: l.colour ?? "transparent" }}
                    />
                    {l.name}
                  </>
                );
                const cls = cn(
                  "flex min-h-9 w-full items-center gap-2 px-2 text-left text-[13.5px] whitespace-nowrap text-ink",
                  l.strong ? "font-semibold" : "font-normal",
                  l.under && "pl-6 text-[13px] text-ink-3",
                );
                return (
                  <tr key={l.pick ?? l.key ?? l.name}>
                    <th
                      scope="row"
                      className={cn("sticky left-0 z-10 border-b border-line p-0", on ? "bg-raised" : "bg-tile")}
                    >
                      <div className="group flex items-center pr-2">
                        {l.pick ? (
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => choose(l.pick!)}
                            className={cn(cls, "cursor-pointer border-0 bg-transparent hover:bg-raised")}
                          >
                            {name}
                          </button>
                        ) : (
                          <div className={cls}>{name}</div>
                        )}
                        {l.id != null && (
                          <button
                            type="button"
                            aria-label={`Change ${l.name}`}
                            onClick={() => edit(l.id!)}
                            className={ICON}
                          >
                            <Duo g={PENCIL} strokeWidth={2} />
                          </button>
                        )}
                      </div>
                    </th>
                    {sheet.years.map((y, i) => {
                      const g = l.goal?.(y);
                      const said =
                        g?.by == null
                          ? undefined
                          : `Goal ${money(g.goal!)}, ${g.pace == null ? "" : `${money(g.pace)} at your pace, `}${gap(g.by).toLowerCase()}`;
                      return (
                        <td
                          key={y.year}
                          title={said}
                          className={cn(
                            "num relative h-9 border-b border-line px-2 text-right whitespace-nowrap",
                            y.when === "ahead" ? "text-ink-2" : "text-ink",
                            l.strong && "font-semibold",
                            l.tone?.(y),
                            on && "bg-raised",
                            i === at && lit,
                          )}
                        >
                          {l.cell(y)}
                          {said && <Wash by={g!.by!} said={said} />}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      {marked && (
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 px-2 text-[13px] text-ink-3">
          <span className="inline-flex items-center gap-2">
            <span className="relative h-5 w-7">
              <Wash by={1} />
            </span>
            Ahead of its goal
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="relative h-5 w-7">
              <Wash by={-1} />
            </span>
            Behind its goal
          </span>
        </div>
      )}
    </Card>
  );
}

/** Nothing on the sheet: add the first thing, bring one in from a file, or start from balances from before it. */
function NoSheet({ sheet }: { sheet: Sheet }) {
  const [item, setItem] = useState<ItemOpen>(null);
  const file = useRef<HTMLInputElement>(null);
  const [unread, setUnread] = useState(false);
  const change = useSheetChange();
  const load = async (f: File | undefined) => {
    if (!f) return;
    change.reset();
    try {
      const body: unknown = JSON.parse(await f.text());
      setUnread(false);
      change.mutate({ method: "POST", path: "sheet", body });
    } catch {
      setUnread(true);
    }
  };
  return (
    <>
      <PageHead over="What we own and owe" title="Balance sheet" />
      <ItemPanel sheet={sheet} open={item} onClose={() => setItem(null)} />
      <EmptyState
        g={I.networth}
        tone="invest"
        title="Every year, side by side"
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button primary disabled={change.isPending} onClick={() => setItem("own")}>
              Add the first item
            </Button>
            {sheet.can_start && (
              <Button
                disabled={change.isPending}
                onClick={() => {
                  setUnread(false);
                  change.mutate({ method: "POST", path: "sheet/start" });
                }}
              >
                Start from our balances
              </Button>
            )}
            <Button disabled={change.isPending} onClick={() => file.current?.click()}>
              Load a sheet file
            </Button>
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              aria-label="Sheet file"
              className="hidden"
              onChange={(e) => {
                void load(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        }
      >
        What we own, what we owe and where it's heading. After that, it's a few figures to update when they change.
      </EmptyState>
      {(unread || change.isError) && (
        <ErrorText>{unread ? "That file isn't a sheet the app can read." : errorMessage(change.error)}</ErrorText>
      )}
      <Removed sheet={sheet} />
    </>
  );
}
