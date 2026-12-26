/**
 * Update balances: one figure a row for one year, with net worth and what moved it as they're typed. It opens on this
 * year; the arrows reach past years, and years ahead, where a blank is worked out and a figure is a plan.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { errorMessage } from "~/features/common/api";
import { Loading } from "~/features/common/brand";
import { BigNumber, Card, CardHead } from "~/features/common/ds";
import { money, parseMoney } from "~/features/common/format";
import { Chip } from "~/features/common/icons";
import { useToast } from "~/features/common/overlay";
import { Button, ErrorText, Input, PageHead, cn } from "~/features/common/ui";
import {
  LOOK,
  OWED_COLOUR,
  OWNED,
  groupName,
  plain,
  sheetQuery,
  signed,
  useSheetChange,
  type Sheet,
  type SheetRow,
} from "~/features/sheet/api";
import { ItemPanel } from "~/features/sheet/ItemPanel";
import { YearStep } from "~/features/sheet/YearStep";

export function UpdatePage({ year }: { year?: number }) {
  const q = useQuery(sheetQuery);
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  if (q.isError) return <ErrorText>{errorMessage(q.error)}</ErrorText>;
  if (!q.data) return <Loading />;
  const sheet = q.data;
  if (!sheet.rows.length)
    return (
      <>
        <PageHead over="Balance sheet" title="Update balances" />
        <Card>
          <p className="m-0 text-ink-2">
            There's no balance sheet yet. <Link to="/">Start one</Link>, then update it here.
          </p>
        </Card>
      </>
    );
  // One year before the first can be typed too, which adds it to the sheet.
  const lo = sheet.years[0].year - 1;
  const hi = sheet.years[sheet.years.length - 1].year;
  const at = year && year >= lo && year <= hi ? year : sheet.this_year;
  const go = (y: number) =>
    y >= lo && y <= hi
      ? () => void navigate({ to: "/update", search: y === sheet.this_year ? {} : { year: y } })
      : undefined;
  return (
    <>
      <PageHead
        over="Balance sheet"
        title="Update balances"
        actions={<Button onClick={() => setAdding(!adding)}>Add an item</Button>}
      />
      <ItemPanel sheet={sheet} open={adding ? "own" : null} onClose={() => setAdding(false)} />
      <Card className="py-3 sm:mx-auto sm:w-full sm:max-w-[420px] sm:py-3">
        <YearStep onBack={go(at - 1)} onNext={go(at + 1)}>
          <div aria-live="polite">
            <div className="num text-[22px] leading-7 font-semibold">{at}</div>
            <div className="text-[13px] text-ink-3">
              {at === sheet.this_year ? "This year" : at < sheet.this_year ? "A past year" : "A year ahead"}
            </div>
          </div>
        </YearStep>
      </Card>
      <YearForm key={at} sheet={sheet} year={at} />
    </>
  );
}

function YearForm({ sheet, year }: { sheet: Sheet; year: number }) {
  const toast = useToast();
  const [text, setText] = useState<Record<number, string>>({});
  const [tried, setTried] = useState(false);
  const save = useSheetChange(() => {
    setText({});
    setTried(false);
    toast(`Saved ${year}`);
  });
  const now = sheet.years.find((y) => y.year === year);
  const before = sheet.years.find((y) => y.year === year - 1);
  const ahead = year > sheet.this_year;
  // A year that's come around with only its plan on the sheet: saving says these are the real figures, moved or not.
  const planned = !ahead && !!now?.typed.length && !sheet.checked.includes(year);

  const rows = sheet.rows.filter((r) => !r.ended || year < r.ended);
  const fields = rows.map((r) => {
    const was = now?.values[r.id] ?? 0;
    const typed = !!now?.typed.includes(r.id);
    const shown = text[r.id] ?? (typed ? plain(was) : "");
    const blank = !shown.trim();
    const parsed = blank ? null : parseMoney(shown);
    // A blank is worked out, except where a figure has been given for a year that isn't ahead.
    const bad = blank ? typed && !ahead : parsed == null;
    const changed = blank ? typed : parsed !== was || !typed;
    return { r, was, typed, shown, blank, bad, changed, value: parsed ?? was };
  });
  const bad = fields.find((f) => f.bad);
  const changed = fields.filter((f) => f.changed && !f.bad);
  // Today's balances are kept each time they're saved, so this year can be saved with nothing changed: standing still
  // is part of the pace too.
  const today = year === sheet.this_year;
  const sending = planned || today ? fields.filter((f) => !f.bad && (!f.blank || f.changed)) : changed;
  const cleared = changed.some((f) => f.blank);
  const sum = (test: (r: SheetRow) => boolean) => fields.reduce((t, f) => t + (test(f.r) ? f.value : 0), 0);
  const net = sum((r) => !r.owed) - sum((r) => r.owed);
  const moves = [
    ...OWNED.filter((k) => sheet.rows.some((r) => r.kind === k)).map((k) => ({
      name: groupName(sheet, k),
      colour: LOOK[k].colour,
      by: sum((r) => r.kind === k) - (before?.groups[k] ?? 0),
    })),
    ...(sheet.rows.some((r) => r.owed)
      ? [{ name: "Debts", colour: OWED_COLOUR, by: (before?.debts ?? 0) - sum((r) => r.owed) }]
      : []),
  ];
  const most = Math.max(1, ...moves.map((m) => Math.abs(m.by)));
  const submit = () => {
    setTried(true);
    if (bad || !sending.length) return;
    save.mutate({
      method: "PUT",
      path: `sheet/years/${year}`,
      body: { values: Object.fromEntries(sending.map((f) => [f.r.id, f.blank ? null : f.value])) },
    });
  };
  const tone = (by: number) => (!by ? "text-ink-3" : by > 0 ? "text-good" : "text-bad");

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col gap-4 md:grid md:grid-cols-[minmax(0,1fr)_minmax(280px,360px)] md:items-start"
    >
      <Card className="gap-0">
        <div className="hidden justify-end gap-4 border-b border-line pb-2 text-[13px] text-ink-3 sm:flex">
          {before && <span className="w-[120px] text-right">End of {before.year}</span>}
          <span className="w-[170px] text-right">{year === sheet.this_year ? `${year} now` : year}</span>
          {before && <span className="w-[120px] text-right">Change</span>}
        </div>
        {fields.map((f) => {
          const last = before?.values[f.r.id] ?? 0;
          const by = f.value - last;
          const wrong = f.bad && (tried || !f.blank);
          const note = wrong
            ? "Not a number yet"
            : f.blank && f.typed
              ? "Worked out"
              : signed(by) === "$0"
                ? "–"
                : signed(by);
          return (
            <div key={f.r.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0 sm:gap-4">
              <Chip g={LOOK[f.r.kind].g} tone={LOOK[f.r.kind].tone} size="md" />
              <label htmlFor={`row-${f.r.id}`} className="min-w-0 flex-1 font-semibold">
                {f.r.name}
                {before && (
                  <span
                    className={cn(
                      "num block text-[12px] font-normal sm:hidden",
                      wrong ? "text-warn" : tone(f.r.owed ? -by : by),
                    )}
                  >
                    {note}
                  </span>
                )}
              </label>
              {before && (
                <span className="num hidden w-[120px] text-right text-[14px] text-ink-3 sm:block">{money(last)}</span>
              )}
              <span className="w-[136px] flex-none sm:w-[170px]">
                <Input
                  id={`row-${f.r.id}`}
                  inputMode="decimal"
                  autoComplete="off"
                  className="text-right"
                  value={f.shown}
                  placeholder={plain(f.was)}
                  aria-invalid={wrong || undefined}
                  onChange={(e) => {
                    const v = e.target.value;
                    setText((t) => ({ ...t, [f.r.id]: v }));
                  }}
                />
              </span>
              {before && (
                <span
                  className={cn(
                    "num hidden w-[120px] text-right text-[14px] sm:block",
                    wrong ? "text-warn" : tone(f.r.owed ? -by : by),
                  )}
                >
                  {note}
                </span>
              )}
            </div>
          );
        })}
      </Card>

      <div className="contents md:sticky md:top-28 md:flex md:flex-col md:gap-4">
        <Card>
          <div aria-live="polite" aria-atomic="true">
            <div className="text-[13px] text-ink-3">Net worth, {year}</div>
            <BigNumber size="md">{money(net)}</BigNumber>
            {before && (
              <div className={cn("text-[14px]", tone(net - before.net))}>
                {signed(net - before.net)} on {before.year}
              </div>
            )}
          </div>
          {before && (
            <>
              <CardHead title="What moved it" />
              <div className="flex flex-col gap-3">
                {moves.map((m) => {
                  const w = (Math.abs(m.by) / most) * 50;
                  return (
                    <div key={m.name}>
                      <div className="flex justify-between gap-3 text-[14px]">
                        <span>{m.name}</span>
                        <span className={cn("num", tone(m.by))}>{signed(m.by)}</span>
                      </div>
                      <div aria-hidden className="relative mt-1.5 h-2 rounded-full bg-raised">
                        <i
                          className="absolute inset-y-0 rounded-full"
                          style={{ left: `${m.by >= 0 ? 50 : 50 - w}%`, width: `${w}%`, background: m.colour }}
                        />
                        <i className="absolute -inset-y-[3px] left-1/2 w-px bg-ink-3" />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>
        <div aria-live="polite" className={cn("text-[14px]", tried && bad ? "text-warn" : "text-ink-2")}>
          {tried && bad
            ? `${bad.r.name}: ${bad.blank ? "type a figure, or 0" : "that isn't a number yet"}.`
            : cleared
              ? "Blank rows are worked out when you save."
              : ahead
                ? "A figure here is a plan for that year. Leave a row blank to have it worked out."
                : planned
                  ? `These are still the plans for ${year}. Type what each one really was, then save.`
                  : today
                    ? "Save each fortnight, even if little has moved. It keeps today's balances, so Goals can see your pace."
                    : "Saving works out every year ahead again."}
        </div>
        {save.isError && <ErrorText>{errorMessage(save.error)}</ErrorText>}
        <div
          className={cn(
            "flex gap-2",
            (changed.length > 0 || planned || bad) &&
              "sticky bottom-[max(env(safe-area-inset-bottom),16px)] z-10 sm:static",
          )}
        >
          <Link
            to="/"
            className="press inline-flex min-h-[46px] flex-1 items-center justify-center rounded-xl border border-line bg-tile-2 px-4 text-[14px] font-semibold text-ink no-underline"
          >
            Back to the sheet
          </Link>
          <Button
            primary
            type="submit"
            disabled={save.isPending || (!sending.length && !bad)}
            className="min-h-[46px] flex-1"
          >
            {save.isPending ? "Saving…" : `Save ${year}`}
          </Button>
        </div>
      </div>
    </form>
  );
}
