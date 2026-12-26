/**
 * Goals: where net worth, or any item, should be at the end of each year, against how it went. Goals are kept apart from
 * the sheet, so they stay put as its figures change: a year that's been updated shows its actual, and one ahead shows
 * where the pace money is really moving at takes it, or the sheet's projection until there is one.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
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
import { LOOK, guideQuery, plain, sheetQuery, useSheetChange, type Sheet, type SheetYear } from "~/features/sheet/api";
import { PaceCard } from "~/features/sheet/PaceCard";
import { against, dollar, gap, goalOf, tone, valueOf, type Measure } from "~/features/sheet/goals";
import { YearChart } from "~/features/sheet/YearChart";

const NET: Measure = { id: 0, name: "Net worth", owed: false, colour: "var(--color-accent-fill)" };

type Result = ReturnType<typeof against>;
/** What a year is shown as: a year ahead by its pace, once there is one. */
const shownOf = (y: SheetYear, r: Result) => (y.when === "ahead" ? (r.pace ?? r.value) : r.value);

/** How a year went, or is going, in a couple of words. */
function verdict({ by, actual, pace }: Result, when: SheetYear["when"]) {
  if (by == null) return "No goal";
  if (when === "past" && actual) return by < 0 ? "Missed" : "Made it";
  if (when === "ahead" || pace != null) return by < 0 ? "Falls short" : "On track";
  return by < 0 ? "Not there yet" : "There";
}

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

  const start = useSheetChange(() => toast("Goals set to where you're heading. Now aim higher"));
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
    s.actual
      ? c.when === "now"
        ? "So far"
        : "Actual"
      : c.when === "ahead"
        ? s.pace == null
          ? "On the sheet"
          : "At your pace"
        : "Not updated yet";

  // A phone's form is a sheet over the page; anywhere else it has the page to itself.
  const alone = editing && !phone;
  return (
    <>
      <PageHead
        over="From the balance sheet"
        title="Goals"
        actions={!alone && <Button onClick={() => setEditing(true)}>{any ? "Change goals" : "Set goals"}</Button>}
      />
      {due && !alone && (
        <Card className="flex-row flex-wrap items-center justify-between gap-3">
          <span className="text-[14px] text-ink-2">
            {due.year} still has its planned figures. Type the real ones to see how you went.
          </span>
          <Link to="/update" search={{ year: due.year }} className="font-semibold text-teal no-underline">
            Update {due.year}
          </Link>
        </Card>
      )}
      {!alone && (
        <div role="group" aria-label="Goals for" className="flex flex-wrap gap-2">
          {measures.map((x) => (
            <ChoiceChip key={x.id} pressed={x.id === m.id} onClick={() => setPicked(x.id)}>
              <i aria-hidden className="size-2.5 flex-none rounded-[3px]" style={{ background: x.colour }} />
              {x.name}
            </ChoiceChip>
          ))}
        </div>
      )}
      <div className={cn(editing ? "w-full max-w-[800px]" : "contents")}>
        <GoalEditor key={m.id} sheet={sheet} m={m} open={editing} onClose={() => setEditing(false)} />
      </div>

      {alone ? null : !Object.keys(sheet.goals).length ? (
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
          them to where you&apos;d land if nothing changes, ready for you to aim higher.
        </EmptyState>
      ) : (
        <Card lit aria-label={`${m.name} against its goals`}>
          <div className="flex flex-wrap items-end gap-x-12 gap-y-3" aria-live="polite" aria-atomic="true">
            <div>
              <div className="text-[14px] text-ink-2">
                {m.name}, {y.year} · {status(y, r).toLowerCase()}
              </div>
              <BigNumber>{money(shownOf(y, r))}</BigNumber>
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
            up={[{ key: "value", colour: m.colour, values: results.map((c, i) => shownOf(years[i], c)) }]}
            down={[{ key: "under", colour: m.colour, values: results.map((c, i) => -shownOf(years[i], c)) }]}
            marks={results.map((c) => c.goal)}
            at={at}
            onHover={setHover}
            onPick={pick}
            label={`${m.name} by year`}
            describe={(i) => {
              const c = results[i];
              const goal = c.by == null ? "no goal" : `goal ${money(c.goal!)}, ${gap(c.by)}`;
              return `${years[i].year}, ${status(years[i], c)}: ${money(shownOf(years[i], c))}, ${goal}`;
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
            <span>
              Striped: {results.some((c) => c.pace != null) ? "at your pace" : "the balance sheet's projection"}
            </span>
            {m.owed && <span>For a debt, under the goal is ahead</span>}
          </div>
        </Card>
      )}

      {!alone && <PaceCard key={`pace-${m.id}`} sheet={sheet} m={m} y={y} goal={r.goal} />}

      {any && !alone && (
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
                    <span className="num block text-[15px] text-ink">{money(shownOf(c, s))}</span>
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
                        <span className="num">{money(shownOf(y, s))}</span>, goal{" "}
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

/** What "nothing changes" means for an item, in its own numbers. */
function basis(sheet: Sheet, m: Measure): string {
  const r = sheet.rows.find((x) => x.id === m.id);
  if (!r) return "every item growing, and being paid off, the way the balance sheet has it";
  const rate = `${r.rate_bp / 100}%`;
  const from = r.yearly_from && r.yearly_from > sheet.this_year ? ` from ${r.yearly_from}` : "";
  const parts = r.owed
    ? [`${rate} interest`, `${money(r.yearly)} repaid a year${from}`]
    : [r.rate_bp && `${rate} growth a year`, r.yearly && `${money(r.yearly)} added a year${from}`];
  if (r.kind === "loan" && sheet.rows.some((x) => x.offsets)) parts.push("your savings offsetting it");
  if (sheet.years.some((y) => y.when === "ahead" && y.typed.includes(r.id)))
    parts.push("the figures planned on the balance sheet");
  const said = parts.filter(Boolean) as string[];
  if (!said.length) return "it staying as it is now";
  return said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]}` : said[0];
}

/** A year of the form: the year, where it lands anyway, its goal and what that takes. A phone stacks all but the goal. */
const ROW = "grid grid-cols-[minmax(0,1fr)_150px] items-center gap-x-4 sm:grid-cols-[70px_1fr_170px_1fr]";

/**
 * One measure's goals, a year at a time, from this year on. A blank year has none. Beside each is where it would land
 * anyway, carrying on from the goals before it, so a goal that asks for nothing stands out.
 */
function GoalEditor({ sheet, m, open, onClose }: { sheet: Sheet; m: Measure; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [text, setText] = useState<Record<number, string>>({});
  const save = useSheetChange(() => {
    toast(`Saved the goals for ${m.name}`);
    setText({});
    onClose();
  });
  const typed = sheet.years
    .filter((y) => y.when !== "past")
    .map((y) => {
      const was = goalOf(sheet, m, y.year);
      const shown = text[y.year] ?? (was == null ? "" : plain(was));
      const value = shown.trim() ? parseMoney(shown) : null;
      return { y, was, shown, value, bad: !!shown.trim() && value == null };
    });
  const goals = Object.fromEntries(typed.flatMap((f) => (f.value == null ? [] : [[f.y.year, f.value]])));
  // Net worth isn't worked out from its own goals, so it's asked for once.
  const guide = useQuery({
    ...guideQuery(m.id, m.id ? goals : {}),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const fields = typed.map((f) => {
    const anyway = dollar(guide.data?.years[f.y.year] ?? valueOf(m, f.y));
    const by = f.value == null ? null : dollar(m.owed ? anyway - f.value : f.value - anyway) || 0;
    return { ...f, anyway, by };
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
      error={
        bad
          ? `${bad.y.year}: that isn't a number yet.`
          : save.isError
            ? errorMessage(save.error)
            : guide.isError
              ? errorMessage(guide.error)
              : undefined
      }
      onSave={() =>
        save.mutate({
          method: "PUT",
          path: "sheet/goals",
          body: { goals: changed.map((f) => ({ id: m.id, year: f.y.year, amount: f.value })) },
        })
      }
    >
      <div className="flex flex-col">
        <div aria-hidden className={cn(ROW, "hidden border-b border-line pb-2 text-[13px] text-ink-3 sm:grid")}>
          <span>End of</span>
          <span className="text-right">If nothing changes</span>
          <span className="text-right">{m.owed ? "Goal, still owing" : "Goal"}</span>
          <span className="text-right">{m.owed ? "Extra to pay off" : "Extra needed"}</span>
        </div>
        {fields.map((f) => {
          const id = `goal-${m.id}-${f.y.year}`;
          const { by } = f;
          const extra = by == null ? "" : by > 0 ? money(by) : by ? "You'd beat it anyway" : "None";
          const colour = by == null || !by ? "text-ink-3" : by > 0 ? "text-good" : "text-warn";
          return (
            <div key={f.y.year} className={cn(ROW, "border-b border-line py-2 last:border-b-0 sm:py-1")}>
              <label htmlFor={id} className="num font-semibold">
                {f.y.year}
              </label>
              <span id={`${id}-guide`} className="text-[13px] text-ink-3 sm:text-right sm:text-[14px] sm:text-ink-2">
                <span className="sm:sr-only">If nothing changes </span>
                <span className="num">{money(f.anyway)}</span>
              </span>
              <span className="col-start-2 row-span-3 row-start-1 sm:col-start-3 sm:row-span-1">
                <Input
                  id={id}
                  inputMode="decimal"
                  autoComplete="off"
                  className="text-right"
                  value={f.shown}
                  placeholder="No goal"
                  aria-invalid={f.bad || undefined}
                  aria-describedby={`${id}-guide ${id}-extra`}
                  onChange={(e) => {
                    const v = e.target.value;
                    setText((t) => ({ ...t, [f.y.year]: v }));
                  }}
                />
              </span>
              <span
                id={`${id}-extra`}
                className={cn("min-h-5 text-[13px] sm:min-h-0 sm:text-right sm:text-[14px]", colour)}
              >
                {by != null && by >= 0 && <span className="sm:sr-only">Extra: </span>}
                <span className={cn(!!by && by > 0 && "num")}>{extra}</span>
              </span>
            </div>
          );
        })}
      </div>
      <p className="m-0 text-[13px] text-ink-3">
        If nothing changes: {basis(sheet, m)}.{!!m.id && " Each year carries on from the goal before it."}
      </p>
    </EditPanel>
  );
}
