/**
 * How fast money is really moving, from the balances kept each time they're saved: what an account puts away (or a debt
 * comes down by) a fortnight, against what the chosen year's goal needs. Until there's enough to tell, how far off it is.
 */
import { useState } from "react";
import { errorMessage } from "~/features/common/api";
import { Card, CardHead } from "~/features/common/ds";
import { EditPanel, QuietButton } from "~/features/common/entity";
import { daysBetween, longDate, money, parseMoney, shortDate, todayIso } from "~/features/common/format";
import { useToast } from "~/features/common/overlay";
import { Button, ErrorText, Input, cn } from "~/features/common/ui";
import { signed, useSheetChange, type Sheet, type SheetYear } from "~/features/sheet/api";
import type { Measure } from "~/features/sheet/goals";

// As the sums have it: three updates, four weeks from first to last.
const UPDATES = 3;
const DAYS = 28;
type Points = { date: string; amount: number }[];

const weeks = (p: Points) => Math.round(daysBetween(p[0].date, p[p.length - 1].date) / 7);
/** Whether a move is the right way: up for savings, down for a debt. */
const tone = (by: number, owed: boolean) => (!by ? "text-ink-3" : by > 0 !== owed ? "text-good" : "text-bad");

export function PaceCard({ sheet, m, y, goal }: { sheet: Sheet; m: Measure; y: SheetYear; goal: number | null }) {
  const [older, setOlder] = useState(false);
  const paced = sheet.rows.filter((r) => sheet.pace.items[r.id] && (!r.ended || r.ended > sheet.this_year));
  if (!m.id) {
    if (!paced.length) return null;
    const going = paced.filter((r) => sheet.pace.items[r.id].fortnight != null);
    const total = going.reduce((t, r) => t + sheet.pace.items[r.id].fortnight! * (r.owed ? -1 : 1), 0);
    const most = Math.max(0, ...paced.map((r) => sheet.pace.items[r.id].points.length));
    return (
      <Card aria-label="Your pace">
        <CardHead title="Your pace" />
        {going.length ? (
          <>
            <Pace by={total} owed={false} />
            <div className="flex flex-wrap gap-x-8 gap-y-2 text-[14px]">
              {going.map((r) => (
                <span key={r.id} className="text-ink-2">
                  {r.name}{" "}
                  <span className={cn("num", tone(sheet.pace.items[r.id].fortnight!, r.owed))}>
                    {signed(sheet.pace.items[r.id].fortnight!)}
                  </span>
                </span>
              ))}
            </div>
            <p className="m-0 text-[13px] text-ink-3">
              Accounts and debts go on at this pace. Everything else keeps the growth on the balance sheet.
            </p>
          </>
        ) : (
          <Waiting count={most} />
        )}
      </Card>
    );
  }
  const item = sheet.pace.items[m.id];
  if (!item) return null;
  const { points, fortnight } = item;
  const latest = points[points.length - 1];
  const end = `${y.year}-12-31`;
  const left = daysBetween(todayIso(), end);
  // What the chosen year's goal takes from here, if there's time for it to mean something.
  const need = goal == null || !latest || left < 14 ? null : ((goal - latest.amount) / left) * 14;
  const enough = need != null && (m.owed ? need >= 0 : need <= 0);
  return (
    <Card aria-label="Your pace">
      <CardHead title="Your pace" right={<QuietButton onClick={() => setOlder(true)}>Past balances</QuietButton>} />
      {fortnight == null ? (
        <Waiting count={points.length} short={points.length >= UPDATES} />
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div>
            <Pace by={fortnight} owed={m.owed} />
            <div className="text-[13px] text-ink-3">
              {points.length} updates over {weeks(points)} weeks, last on {shortDate(latest.date)}
            </div>
          </div>
          {need != null && (
            <div>
              <div className="text-[14px] text-ink-2">The {y.year} goal needs</div>
              <div className="text-[20px] leading-8 font-semibold tracking-[-0.03em]">
                {enough ? "Nothing more" : `${signed(Math.round(need / 100) * 100)} a fortnight`}
              </div>
            </div>
          )}
          <Spark points={points} colour={m.colour} />
        </div>
      )}
      <PastBalances m={m} points={points} open={older} onClose={() => setOlder(false)} />
    </Card>
  );
}

function Pace({ by, owed }: { by: number; owed: boolean }) {
  return (
    <div className={cn("text-[26px] leading-9 font-semibold tracking-[-0.03em]", tone(by, owed))}>
      {by ? `${signed(by)} a fortnight` : "Not moving"}
    </div>
  );
}

/** Not enough saved yet: the updates so far, out of the three it takes. */
function Waiting({ count, short }: { count: number; short?: boolean }) {
  return (
    <div className="flex items-center gap-4">
      <span aria-hidden className="flex flex-none gap-1.5">
        {Array.from({ length: UPDATES }, (_, i) => (
          <i key={i} className={cn("size-3 rounded-full", i < count ? "bg-teal" : "border border-line-2")} />
        ))}
      </span>
      <p className="m-0 text-[14px] text-ink-2">
        {short
          ? `Nearly there: it takes ${DAYS / 7} weeks from the first update to the last.`
          : `${count} of ${UPDATES} updates. Save your balances each fortnight, and goals are judged by how you're really going.`}
      </p>
    </div>
  );
}

/** The balances so far, by date. */
function Spark({ points, colour }: { points: Points; colour: string }) {
  const [W, H] = [220, 56];
  const all = points.map((p) => p.amount);
  const lo = Math.min(...all);
  const range = Math.max(...all) - lo || 1;
  const days = daysBetween(points[0].date, points[points.length - 1].date) || 1;
  const at = points.map((p) => [
    6 + (daysBetween(points[0].date, p.date) / days) * (W - 12),
    H - 8 - ((p.amount - lo) / range) * (H - 16),
  ]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-[220px]" role="img" aria-label="Balances over time">
      <polyline points={at.map((p) => p.join(",")).join(" ")} fill="none" stroke={colour} strokeWidth={2.4} />
      {at.map(([x, y], i) => (
        <circle key={points[i].date} cx={x} cy={y} r={4} fill={colour}>
          <title>
            {longDate(points[i].date)}: {money(points[i].amount)}
          </title>
        </circle>
      ))}
    </svg>
  );
}

/** Balances from before they were kept, out of a banking app, so there's a pace straight away. */
function PastBalances({
  m,
  points,
  open,
  onClose,
}: {
  m: Measure;
  points: Points;
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const [date, setDate] = useState("");
  const [text, setText] = useState("");
  const amount = parseMoney(text);
  const change = useSheetChange(() => {
    toast("Saved");
    setDate("");
    setText("");
  });
  const send = (body: { date: string; amount: number | null }) =>
    change.mutate({ method: "POST", path: "sheet/moves", body: { id: m.id, ...body } });
  return (
    <EditPanel
      open={open}
      onClose={() => {
        change.reset();
        onClose();
      }}
      title={`Past balances for ${m.name}`}
      saveLabel="Add"
      saving={change.isPending}
      canSave={!!date && amount != null}
      onSave={() => amount != null && send({ date, amount })}
    >
      <p className="m-0 text-[14px] text-ink-2">
        Look back in your banking app and add what it was a few weeks ago, for a pace straight away.
      </p>
      <div className="grid max-w-[420px] grid-cols-2 gap-3">
        <label className="text-[13px] text-ink-2">
          Date
          <Input type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="text-[13px] text-ink-2">
          {m.owed ? "Owing then" : "Balance then"}
          <Input inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      </div>
      {change.isError && <ErrorText>{errorMessage(change.error)}</ErrorText>}
      <div className="flex max-w-[420px] flex-col">
        {[...points].reverse().map((p) => (
          <div key={p.date} className="flex items-center gap-3 border-b border-line py-1.5 text-[14px] last:border-b-0">
            <span className="flex-1 text-ink-2">{longDate(p.date)}</span>
            <span className="num">{money(p.amount)}</span>
            <Button
              aria-label={`Forget ${longDate(p.date)}`}
              disabled={change.isPending}
              onClick={() => send({ date: p.date, amount: null })}
            >
              Forget
            </Button>
          </div>
        ))}
      </div>
    </EditPanel>
  );
}
