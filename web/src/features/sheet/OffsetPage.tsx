/**
 * Mortgage offset: when our savings cover the home loan, and the interest they save on the way. All of it comes from
 * the balance sheet; the sliders try a change from next year and save nothing.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { errorMessage } from "~/features/common/api";
import { Loading } from "~/features/common/brand";
import { BigNumber, Card, CardHead, EmptyState } from "~/features/common/ds";
import { QuietButton, useIsPhone } from "~/features/common/entity";
import { money } from "~/features/common/format";
import { I } from "~/features/common/icons";
import { ErrorText, PageHead, cn } from "~/features/common/ui";
import { LOOK, OWED_COLOUR, offsetQuery, type Offset, type OffsetTry, type OffsetYear } from "~/features/sheet/api";
import { MeetChart } from "~/features/sheet/MeetChart";
import { YearChart } from "~/features/sheet/YearChart";

const GOOD = "var(--color-savings-fill)";
const LINK = "font-semibold text-teal no-underline";

export function OffsetPage() {
  const plan = useQuery(offsetQuery());
  if (plan.isError) return <ErrorText>{errorMessage(plan.error)}</ErrorText>;
  if (!plan.data) return <Loading />;
  if (!plan.data.years.length)
    return (
      <>
        <PageHead over="From the balance sheet" title="Mortgage offset" />
        <EmptyState
          g={I.loan}
          tone="offset"
          title="No home loan on the sheet"
          action={
            <Link to="/" className={LINK}>
              Add one on the balance sheet
            </Link>
          }
        >
          With a home loan there, this shows when your savings cover it and the interest they save.
        </EmptyState>
      </>
    );
  return <Filled plan={plan.data} />;
}

const names = (list: string[]) =>
  list.length < 2 ? (list[0] ?? "Nothing yet") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;

/** Interest over the years ahead that are shown. */
const ahead = (o: Offset, of: (y: OffsetYear) => number | null) =>
  o.years.reduce((t, y) => t + (y.when === "ahead" ? (of(y) ?? 0) : 0), 0);

function Filled({ plan }: { plan: Offset }) {
  const phone = useIsPhone();
  const [chosen, setChosen] = useState(plan.this_year);
  const [hover, setHover] = useState<number | null>(null);
  const [change, setChange] = useState<OffsetTry>({});
  const trying = Object.keys(change).length > 0;
  const tried = useQuery({ ...offsetQuery(change), enabled: trying, placeholderData: keepPreviousData });
  const o = trying && tried.data ? tried.data : plan;
  const { years } = o;
  const last = years[years.length - 1].year;
  const found = years.findIndex((y) => y.year === chosen);
  const at = hover ?? Math.max(0, found);
  const y = years[at];
  const pick = (i: number) => {
    setHover(null);
    setChosen(years[i].year);
  };
  const when = `${y.year}${y.when === "now" ? " (now)" : y.when === "ahead" ? " (projected)" : ""}`;
  const covered = o.covered == null ? null : o.covered <= o.this_year ? "Now" : String(o.covered);
  const away = o.covered == null ? 0 : o.covered - o.this_year;

  return (
    <>
      <PageHead over="From the balance sheet" title="Mortgage offset" />

      <Card lit aria-label="When savings cover the loan">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
          <div aria-live="polite" aria-atomic="true">
            <div className="text-[14px] text-ink-2">Savings cover the loan</div>
            <BigNumber>{covered ?? "Not yet in sight"}</BigNumber>
            <div className="text-[14px] text-ink-3">
              {away > 0
                ? `By the end of the year, ${away} ${away === 1 ? "year" : "years"} away`
                : covered
                  ? "Every repayment comes straight off the loan"
                  : "At this pace, not in the next few decades"}
            </div>
          </div>
          <div className="sm:text-right">
            <div className="text-[14px] text-ink-2">
              Interest saved, {o.this_year + 1} to {last}
            </div>
            <BigNumber size="md" className="text-good">
              {money(ahead(o, (c) => c.saved))}
            </BigNumber>
            <div className="text-[14px] text-ink-3">{money(ahead(o, (c) => c.interest))} still charged</div>
          </div>
        </div>
        <MeetChart
          years={years}
          plan={trying ? plan.years : undefined}
          at={at}
          onHover={setHover}
          onPick={pick}
          describe={(i) =>
            `${years[i].year}: loan ${money(years[i].loan)}, ${money(years[i].against)} against it, interest saved ${money(years[i].saved ?? 0)}`
          }
          compact={phone}
        />
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink-3">
          <Swatch colour={OWED_COLOUR}>Home loan</Swatch>
          <Swatch colour={LOOK.bank.colour}>{names(o.against)}</Swatch>
          <span>Shaded: what costs interest</span>
          <span>Dashed: projected</span>
          {trying && <span>Faint: the plan now</span>}
        </div>
      </Card>

      {!o.against.length && (
        <p className="m-0 text-[14px] text-ink-2">
          Nothing on the sheet offsets the loan.{" "}
          <Link to="/" className={LINK}>
            Change a bank item
          </Link>{" "}
          and turn on Offsets the home loan.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Home loan" when={when} value={money(y.loan)} note="End of the year" />
        <Tile label="Against it" when={when} value={money(y.against)} note={names(o.against)} />
        <Tile
          label="Costs interest"
          when={when}
          value={y.effective > 0 ? money(y.effective) : "Nothing"}
          note={y.effective > 0 ? "Loan less savings" : `${money(-y.effective)} more than the loan`}
          tone={y.effective > 0 ? undefined : "text-good"}
        />
        <Tile
          label="Interest saved"
          when={when}
          value={y.saved == null ? "–" : money(y.saved)}
          note={y.interest == null ? "The sheet's first year" : `${money(y.interest)} charged`}
          tone={y.saved ? "text-good" : undefined}
        />
      </div>

      <div className={cn("grid gap-4", o.loan && "lg:grid-cols-2")}>
        <Card aria-label="Interest each year">
          <CardHead title="Interest each year" />
          <YearChart
            years={years.map((c) => c.year)}
            ahead={years.map((c) => c.when === "ahead")}
            up={[
              { key: "charged", colour: OWED_COLOUR, values: years.map((c) => c.interest ?? 0) },
              { key: "saved", colour: GOOD, values: years.map((c) => c.saved ?? 0) },
            ]}
            at={at}
            onHover={setHover}
            onPick={pick}
            label="Interest charged and saved, by year"
            describe={(i) =>
              `${years[i].year}: ${money(years[i].interest ?? 0)} charged, ${money(years[i].saved ?? 0)} saved`
            }
            compact={phone}
            size={o.loan ? [620, 260] : undefined}
          />
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink-3">
            <Swatch colour={OWED_COLOUR}>Charged</Swatch>
            <Swatch colour={GOOD}>Saved by the offset</Swatch>
            <span>Hatched: projected</span>
          </div>
          <Split years={years} at={at} />
        </Card>
        {plan.loan && <WhatIf loan={plan.loan} plan={plan} now={o} change={change} onChange={setChange} />}
      </div>
      <p className="m-0 text-[13px] text-ink-3">
        Estimates from yearly balances at one interest rate. Your bank works interest out daily, so its figures will
        differ. General information, not advice.
      </p>
    </>
  );
}

function Swatch({ colour, children }: { colour: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <i className="size-2.5 flex-none rounded-[3px]" style={{ background: colour }} />
      {children}
    </span>
  );
}

function Tile({
  label,
  when,
  value,
  note,
  tone,
}: {
  label: string;
  when: string;
  value: string;
  note: string;
  tone?: string;
}) {
  return (
    <Card as="div" className="gap-0.5 p-3.5 sm:p-[18px]">
      <div className="text-[13px] text-ink-3">
        {label}, {when}
      </div>
      <div className={cn("num text-[18px] font-semibold tracking-[-0.03em] sm:text-[24px]", tone)}>{value}</div>
      <div className="text-[13px] text-ink-3">{note}</div>
    </Card>
  );
}

/** Where a year's repayments go. A year whose loan was typed can't be split, so the next worked-out one stands in. */
function Split({ years, at }: { years: OffsetYear[]; at: number }) {
  const usable = (c: OffsetYear) => c.repaid != null && c.interest != null && c.interest + c.repaid > 0;
  const y = usable(years[at]) ? years[at] : years.find((c, i) => i > at && usable(c));
  if (!y) return null;
  const paid = y.interest! + y.repaid!;
  const share = Math.min(100, (y.interest! / paid) * 100);
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3.5">
      <div className="flex justify-between gap-3 text-[14px]">
        <span className="font-semibold">Where {y.year}&apos;s repayments go</span>
        <span className="num text-ink-3">{money(paid)}</span>
      </div>
      <div aria-hidden className="flex h-6 overflow-hidden rounded-lg bg-raised">
        <i style={{ width: `${share}%`, background: OWED_COLOUR }} />
        <i className="flex-1" style={{ background: LOOK.home.colour }} />
      </div>
      <div className="flex justify-between gap-3 text-[14px]">
        <span>
          Interest <b className="num">{money(y.interest)}</b>
        </span>
        <span>
          {y.repaid! < 0 ? "Added to the loan" : "Off the loan"} <b className="num">{money(Math.abs(y.repaid!))}</b>
        </span>
      </div>
    </div>
  );
}

function WhatIf({
  loan,
  plan,
  now,
  change,
  onChange,
}: {
  loan: NonNullable<Offset["loan"]>;
  plan: Offset;
  now: Offset;
  change: OffsetTry;
  onChange: (t: OffsetTry) => void;
}) {
  const trying = Object.keys(change).length > 0;
  const set = (key: keyof OffsetTry, value: number, was: number) => {
    const next = { ...change };
    if (value === was) delete next[key];
    else next[key] = value;
    onChange(next);
  };
  const STEP = 50_000;
  // Steps of $500 that still land on the repayment as it is.
  const least = loan.yearly % STEP;
  const less = ahead(plan, (c) => c.interest) - ahead(now, (c) => c.interest);
  const sooner = plan.covered != null && now.covered != null ? plan.covered - now.covered : null;
  const years = (k: number) => `${k} ${k === 1 ? "year" : "years"}`;
  const meet = now.covered == null ? "Not in sight" : now.covered <= now.this_year ? "Covered now" : now.covered;
  return (
    <Card aria-label="What if">
      <CardHead
        title="What if, from next year"
        right={
          trying ? (
            <QuietButton onClick={() => onChange({})}>Put back</QuietButton>
          ) : (
            // As tall as Put back, so the sliders stay still when it appears.
            <span className="flex min-h-11 items-center text-[13px] text-ink-3">Just trying it out</span>
          )
        }
      />
      <Slider
        label="Extra into savings a year"
        value={change.extra ?? 0}
        min={0}
        max={5_000_000}
        step={STEP}
        show={money}
        onChange={(v) => set("extra", v, 0)}
      />
      <Slider
        label="Repayments a year"
        value={change.yearly ?? loan.yearly}
        min={least}
        max={least + STEP * Math.max(40, Math.ceil((loan.yearly * 2) / STEP))}
        step={STEP}
        show={money}
        onChange={(v) => set("yearly", v, loan.yearly)}
      />
      <Slider
        label="Interest rate"
        value={change.rate_bp ?? loan.rate_bp}
        min={Math.min(200, loan.rate_bp)}
        max={Math.max(1000, loan.rate_bp)}
        step={1}
        show={(v) => `${(v / 100).toFixed(2)}%`}
        onChange={(v) => set("rate_bp", v, loan.rate_bp)}
      />
      <div aria-live="polite" className="mt-auto grid grid-cols-2 gap-3 border-t border-line pt-3.5">
        <div>
          <div className="text-[13px] text-ink-3">Savings cover the loan</div>
          <div className="num text-[22px] font-semibold tracking-[-0.03em]">{meet}</div>
          <div className={cn("text-[13px]", !sooner ? "text-ink-3" : sooner > 0 ? "text-good" : "text-bad")}>
            {!trying
              ? "The plan now"
              : !sooner
                ? "The same year"
                : `${years(Math.abs(sooner))} ${sooner > 0 ? "sooner" : "later"}`}
          </div>
        </div>
        <div>
          <div className="text-[13px] text-ink-3">Interest charged by {now.years[now.years.length - 1].year}</div>
          <div className="num text-[22px] font-semibold tracking-[-0.03em]">{money(ahead(now, (c) => c.interest))}</div>
          <div className={cn("text-[13px]", !less ? "text-ink-3" : less > 0 ? "text-good" : "text-bad")}>
            {!trying ? "The plan now" : !less ? "The same" : `${money(Math.abs(less))} ${less > 0 ? "less" : "more"}`}
          </div>
        </div>
      </div>
    </Card>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  show,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex justify-between gap-3 text-[14px]">
        <span className="text-ink-2">{label}</span>
        <b className="num">{show(value)}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={show(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 w-full cursor-pointer accent-teal"
      />
    </label>
  );
}
