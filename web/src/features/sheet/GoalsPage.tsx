/**
 * Goals: where net worth, or any item, should be at the end of each year, against how it went. Goals are kept apart from
 * the sheet, so they stay put as its figures change: a year that's been updated shows its actual, and one ahead shows
 * where the sheet is heading.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { errorMessage } from "~/features/common/api";
import { Loading } from "~/features/common/brand";
import { BigNumber, Card, CardHead, ChoiceChip, EmptyState } from "~/features/common/ds";
import { EditPanel, useIsPhone } from "~/features/common/entity";
import { money, parseMoney } from "~/features/common/format";
import { I } from "~/features/common/icons";
import { useToast } from "~/features/common/overlay";
import { Button, ErrorText, Input, PageHead, cn } from "~/features/common/ui";
import { LOOK, plain, sheetQuery, useSheetChange, type Sheet, type SheetYear } from "~/features/sheet/api";
import { YearChart } from "~/features/sheet/YearChart";

/** Something that can have goals: net worth (0) or an item. */
type Measure = { id: number; name: string; owed: boolean; colour: string };
const NET: Measure = { id: 0, name: "Net worth", owed: false, colour: "var(--color-accent-fill)" };

const valueOf = (m: Measure, y: SheetYear) => (m.id ? (y.values[m.id] ?? 0) : y.net);
/** To the dollar: a goal copied from the sheet doesn't need its cents. */
const dollar = (c: number) => Math.round(c / 100) * 100;
const goalOf = (sheet: Sheet, m: Measure, year: number): number | null => sheet.goals[m.id]?.[year] ?? null;

/** One year of a measure against its goal. `by` is how far past the goal it is: less is better for a debt. */
function against(sheet: Sheet, m: Measure, y: SheetYear) {
  const goal = goalOf(sheet, m, y.year);
  const value = valueOf(m, y);
  const row = sheet.rows.find((r) => r.id === m.id);
  const known = y.typed.includes(m.id) || !row || (!!row.ended && y.year >= row.ended);
  const actual = y.when !== "ahead" && sheet.checked.includes(y.year) && known;
  const by = goal == null ? null : dollar(m.owed ? goal - value : value - goal) || 0;
  return { goal, value, actual, by };
}
type Result = ReturnType<typeof against>;

const tone = (by: number | null) => (by == null ? "text-ink-3" : by < 0 ? "text-bad" : "text-good");

/** How a year went, or is going, in a couple of words. */
function verdict({ by, actual }: Result, when: SheetYear["when"]) {
  if (by == null) return "No goal";
  if (when === "past" && actual) return by < 0 ? "Missed" : "Made it";
  if (when === "ahead") return by < 0 ? "Falls short" : "On track";
  return by < 0 ? "Not there yet" : "There";
}
const gap = (by: number) => (by ? `${money(Math.abs(by))} ${by > 0 ? "ahead" : "behind"}` : "Right on it");

export function GoalsPage() {
  const q = useQuery(sheetQuery);
  if (q.isError) return <ErrorText>{errorMessage(q.error)}</ErrorText>;
  if (!q.data) return <Loading />;
  if (!q.data.rows.length)
    return (
      <>
        <PageHead over="From the balance sheet" title="Goals" />
        <EmptyState
          g={I.goal}
          title="Goals start from the balance sheet"
          action={
            <Link to="/" className="font-semibold text-teal no-underline">
              Start the balance sheet
            </Link>
          }
        >
          Once there&apos;s something on it, set where you want to be each year and see how you go.
        </EmptyState>
      </>
    );
  return <Filled sheet={q.data} />;
}

function Filled({ sheet }: { sheet: Sheet }) {
  const phone = useIsPhone();
  const toast = useToast();
  const { years } = sheet;
  const [picked, setPicked] = useState(0);
  const [editing, setEditing] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const measures: Measure[] = [
    NET,
    ...sheet.rows
      .filter((r) => !r.ended || r.ended > sheet.this_year || sheet.goals[r.id])
      .map((r) => ({ id: r.id, name: r.name, owed: r.owed, colour: LOOK[r.kind].colour })),
  ];
  const m = measures.find((x) => x.id === picked) ?? NET;
  const results = years.map((y) => against(sheet, m, y));
  const any = results.some((r) => r.goal != null);

  // Opens on the nearest year with a goal, from now on.
  const next = years.findIndex((y, i) => y.when !== "past" && results[i].goal != null);
  const fallback = next >= 0 ? next : years.findIndex((y) => y.when === "now");
  const at =
    hover ??
    (chosen == null
      ? fallback
      : Math.max(
          0,
          years.findIndex((y) => y.year === chosen),
        ));
  const y = years[at];
  const r = results[at];
  const pick = (i: number) => {
    setHover(null);
    setChosen(years[i].year);
  };

  const start = useSheetChange(() => toast("Goals set from the sheet. Change any of them"));
  const fromSheet = () =>
    start.mutate({
      method: "PUT",
      path: "sheet/goals",
      body: {
        goals: measures
          .filter((x) => years.some((c) => c.when === "ahead" && valueOf(x, c)))
          .flatMap((x) =>
            years
              .filter((c) => c.when === "ahead")
              .map((c) => ({ id: x.id, year: c.year, amount: dollar(valueOf(x, c)) })),
          ),
      },
    });

  const due = years.find((c) => c.when !== "ahead" && c.typed.length && !sheet.checked.includes(c.year));
  const items = measures
    .filter((x) => x.id)
    .map((x) => ({ x, r: against(sheet, x, y) }))
    .filter((c) => c.r.by != null)
    .sort((a, b) => Math.abs(b.r.by!) - Math.abs(a.r.by!));
  const most = Math.max(1, ...items.map((c) => Math.abs(c.r.by!)));
  const status = (c: SheetYear, s: Result) =>
    s.actual ? (c.when === "now" ? "So far" : "Actual") : c.when === "ahead" ? "Heading for" : "Not updated yet";

  return (
    <>
      <PageHead
        over="From the balance sheet"
        title="Goals"
        actions={<Button onClick={() => setEditing(!editing)}>{any ? "Change goals" : "Set goals"}</Button>}
      />
      {due && (
        <Card className="flex-row flex-wrap items-center justify-between gap-3">
          <span className="text-[14px] text-ink-2">
            {due.year} still has its planned figures. Type the real ones to see how you went.
          </span>
          <Link to="/update" search={{ year: due.year }} className="font-semibold text-teal no-underline">
            Update {due.year}
          </Link>
        </Card>
      )}
      <div role="group" aria-label="Goals for" className="flex flex-wrap gap-2">
        {measures.map((x) => (
          <ChoiceChip
            key={x.id}
            pressed={x.id === m.id}
            onClick={() => {
              setPicked(x.id);
              setEditing(false);
            }}
          >
            <i aria-hidden className="size-2.5 flex-none rounded-[3px]" style={{ background: x.colour }} />
            {x.name}
          </ChoiceChip>
        ))}
      </div>
      <GoalEditor key={m.id} sheet={sheet} m={m} open={editing} onClose={() => setEditing(false)} />

      {!Object.keys(sheet.goals).length && !editing ? (
        <EmptyState
          g={I.goal}
          title="Where do you want to be?"
          action={
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <Button primary onClick={fromSheet} disabled={start.isPending}>
                {start.isPending ? "Setting…" : "Use today's sheet as our goals"}
              </Button>
              <Button onClick={() => setEditing(true)}>Type our own</Button>
            </div>
          }
        >
          Goals stay put while your balances change, so each year you can see how you went. Starting from the sheet sets
          one for net worth and every item, and you can change any of them.
        </EmptyState>
      ) : (
        <Card lit aria-label={`${m.name} against its goals`}>
          <div className="flex flex-wrap items-end gap-x-12 gap-y-3" aria-live="polite" aria-atomic="true">
            <div>
              <div className="text-[14px] text-ink-2">
                {m.name}, {y.year} · {status(y, r).toLowerCase()}
              </div>
              <BigNumber>{money(r.value)}</BigNumber>
            </div>
            <div>
              <div className="text-[14px] text-ink-2">Goal</div>
              <div className="num text-[24px] leading-9 font-semibold tracking-[-0.03em]">
                {r.goal == null ? "–" : money(r.goal)}
              </div>
            </div>
            <div>
              <div className="text-[14px] text-ink-2">{verdict(r, y.when)}</div>
              <div className={cn("text-[24px] leading-9 font-semibold tracking-[-0.03em]", tone(r.by))}>
                {r.by == null ? "–" : gap(r.by)}
              </div>
            </div>
          </div>
          <YearChart
            years={years.map((c) => c.year)}
            ahead={results.map((c) => !c.actual)}
            up={[{ key: "value", colour: m.colour, values: results.map((c) => c.value) }]}
            down={[{ key: "under", colour: m.colour, values: results.map((c) => -c.value) }]}
            marks={results.map((c) => c.goal)}
            at={at}
            onHover={setHover}
            onPick={pick}
            label={`${m.name} by year`}
            describe={(i) => {
              const c = results[i];
              const goal = c.by == null ? "no goal" : `goal ${money(c.goal!)}, ${gap(c.by)}`;
              return `${years[i].year}, ${status(years[i], c)}: ${money(c.value)}, ${goal}`;
            }}
            compact={phone}
            size={[1240, 280]}
          />
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink-3">
            <span className="inline-flex items-center gap-2">
              <i className="h-1 w-5 flex-none rounded-full bg-ink" />
              Goal
            </span>
            <span className="inline-flex items-center gap-2">
              <i className="size-2.5 flex-none rounded-[3px]" style={{ background: m.colour }} />
              Actual
            </span>
            <span>Striped: where the sheet is heading</span>
            {m.owed && <span>For a debt, under the goal is ahead</span>}
          </div>
        </Card>
      )}

      {any && (
        <div className="grid gap-4 md:grid-cols-2 md:items-start">
          <Card aria-label="Year by year" className="gap-0">
            <CardHead title="Year by year" />
            {years.map((c, i) => {
              const s = results[i];
              if (s.goal == null) return null;
              return (
                <button
                  key={c.year}
                  type="button"
                  aria-pressed={i === at}
                  onClick={() => pick(i)}
                  className="press -mx-2 flex cursor-pointer items-center gap-3 rounded-xl border-0 bg-transparent px-2 py-2.5 text-left text-ink hover:bg-raised aria-pressed:bg-raised"
                >
                  <span className="num w-11 flex-none font-semibold">{c.year}</span>
                  <span className="min-w-0 flex-1 text-[13px] text-ink-3">
                    <span className="num block text-[15px] text-ink">{money(s.value)}</span>
                    {status(c, s)}, goal <span className="num">{money(s.goal)}</span>
                  </span>
                  <span className={cn("text-right text-[13px]", tone(s.by))}>
                    <b className="block text-[14px] font-semibold">{verdict(s, c.when)}</b>
                    {gap(s.by!)}
                  </span>
                </button>
              );
            })}
          </Card>
          {items.length > 0 && (
            <Card aria-label={`Each item in ${y.year}`}>
              <CardHead title={`Each item in ${y.year}`} />
              <div className="flex flex-col gap-3">
                {items.map(({ x, r: s }) => {
                  const w = (Math.abs(s.by!) / most) * 50;
                  return (
                    <div key={x.id}>
                      <div className="flex justify-between gap-3 text-[14px]">
                        <span>{x.name}</span>
                        <span className={tone(s.by)}>{gap(s.by!)}</span>
                      </div>
                      <div aria-hidden className="relative mt-1.5 h-2 rounded-full bg-raised">
                        <i
                          className="absolute inset-y-0 rounded-full"
                          style={{ left: `${s.by! >= 0 ? 50 : 50 - w}%`, width: `${w}%`, background: x.colour }}
                        />
                        <i className="absolute -inset-y-[3px] left-1/2 w-px bg-ink-3" />
                      </div>
                      <div className="mt-1 text-[12px] text-ink-3">
                        <span className="num">{money(s.value)}</span>, goal{" "}
                        <span className="num">{money(s.goal!)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      )}
      {start.isError && <ErrorText>{errorMessage(start.error)}</ErrorText>}
    </>
  );
}

/** One measure's goals, a year at a time, from this year on. A blank year has none. */
function GoalEditor({ sheet, m, open, onClose }: { sheet: Sheet; m: Measure; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [text, setText] = useState<Record<number, string>>({});
  const save = useSheetChange(() => {
    toast(`Saved the goals for ${m.name}`);
    setText({});
    onClose();
  });
  const fields = sheet.years
    .filter((y) => y.when !== "past")
    .map((y) => {
      const was = goalOf(sheet, m, y.year);
      const shown = text[y.year] ?? (was == null ? "" : plain(was));
      const value = shown.trim() ? parseMoney(shown) : null;
      return { y, was, shown, value, bad: !!shown.trim() && value == null };
    });
  const bad = fields.find((f) => f.bad);
  const changed = fields.filter((f) => !f.bad && f.value !== f.was);
  return (
    <EditPanel
      open={open}
      onClose={() => {
        setText({});
        save.reset();
        onClose();
      }}
      title={`Goals for ${m.name}`}
      saving={save.isPending}
      canSave={!bad && changed.length > 0}
      error={bad ? `${bad.y.year}: that isn't a number yet.` : save.isError ? errorMessage(save.error) : undefined}
      onSave={() =>
        save.mutate({
          method: "PUT",
          path: "sheet/goals",
          body: { goals: changed.map((f) => ({ id: m.id, year: f.y.year, amount: f.value })) },
        })
      }
    >
      <p className="m-0 text-[14px] text-ink-2">
        {m.owed ? "What should still be owing" : "Where you want it"} at the end of each year. The grey figures are
        where the sheet is heading. Leave a year blank for no goal.
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {fields.map((f) => (
          <label key={f.y.year} className="num text-[13px] text-ink-2">
            {f.y.year}
            <Input
              inputMode="decimal"
              autoComplete="off"
              value={f.shown}
              placeholder={plain(dollar(valueOf(m, f.y)))}
              aria-invalid={f.bad || undefined}
              onChange={(e) => {
                const v = e.target.value;
                setText((t) => ({ ...t, [f.y.year]: v }));
              }}
            />
          </label>
        ))}
      </div>
      <div>
        <Button
          disabled={fields.every((f) => f.shown.trim())}
          onClick={() =>
            setText(
              Object.fromEntries(
                fields.map((f) => [f.y.year, f.shown.trim() ? f.shown : plain(dollar(valueOf(m, f.y)))]),
              ),
            )
          }
        >
          Fill the blanks from the sheet
        </Button>
      </div>
    </EditPanel>
  );
}
