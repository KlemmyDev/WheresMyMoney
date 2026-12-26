/**
 * Early retirement: the first year the balance sheet could pay for life without work. One picture answers it (what
 * could be spent a year, by the year work stops, against what we'd spend), and a second shows the money lasting, or
 * not, for whichever year is chosen. The sliders save nothing until they're kept.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { apiSend, errorMessage } from "~/features/common/api";
import { Loading } from "~/features/common/brand";
import { BigNumber, Card, CardHead, EmptyState } from "~/features/common/ds";
import { QuietButton, useIsPhone } from "~/features/common/entity";
import { money, parseMoney } from "~/features/common/format";
import { I } from "~/features/common/icons";
import { useToast } from "~/features/common/overlay";
import { Button, ErrorText, Input, PageHead, cn } from "~/features/common/ui";
import { LOOK, OWED_COLOUR, stopQuery, type Stop, type StopPlan, type StopYear } from "~/features/sheet/api";
import { Slider, reach } from "~/features/sheet/Slider";
import { YearChart } from "~/features/sheet/YearChart";

const LINK = "font-semibold text-teal no-underline";
const ENOUGH = "var(--color-savings-fill)";
const SHORT = "var(--color-ink-3)";
const SUPER_OPENS = 60;

type Tried = Partial<StopPlan>;

/** Keeps the plan, and works everything out from it again. */
function useKeep(onKept: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Tried & { born?: number }) => apiSend<Stop>("PUT", "sheet/stop", body),
    onSuccess: (s) => {
      // The page is showing the plain one, so that's replaced; only the what-ifs go.
      qc.setQueryData(stopQuery().queryKey, s);
      qc.removeQueries({ queryKey: ["sheet-stop"], type: "inactive" });
      // The sheet shows ages, from the same year of birth.
      void qc.invalidateQueries({ queryKey: ["sheet"] });
      onKept();
    },
  });
}

export function StopPage() {
  const plan = useQuery(stopQuery());
  if (plan.isError) return <ErrorText>{errorMessage(plan.error)}</ErrorText>;
  if (!plan.data) return <Loading />;
  const s = plan.data;
  if (s.needs.includes("sheet"))
    return (
      <>
        <Head />
        <EmptyState
          g={I.retire}
          tone="savings"
          title="Nothing on the sheet yet"
          action={
            <Link to="/" className={LINK}>
              Start the balance sheet
            </Link>
          }
        >
          With your balances there, this shows when you could stop work.
        </EmptyState>
      </>
    );
  return s.needs.length ? <Ask s={s} /> : <Filled plan={s} />;
}

const Head = () => <PageHead over="From the balance sheet" title="Early retirement" />;

/** The one or two things the sheet doesn't know. */
function Ask({ s }: { s: Stop }) {
  const [spend, setSpend] = useState("");
  const [born, setBorn] = useState(s.born ? String(s.born) : "");
  const keep = useKeep(() => {});
  const amount = parseMoney(spend);
  const year = /^\d{4}$/.test(born.trim()) ? Number(born) : null;
  return (
    <>
      <Head />
      <Card lit>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (amount && year) keep.mutate({ spend: amount, born: year });
          }}
        >
          <CardHead title="What would you spend a year without work?" />
          <p className="m-0 text-[14px] text-ink-2">
            In today&apos;s money, for the whole household, without a home loan. A rough figure is fine: you can drag it
            up and down afterwards.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="w-[180px] text-[13px] text-ink-2">
              Spending a year
              <Input inputMode="decimal" autoComplete="off" value={spend} onChange={(e) => setSpend(e.target.value)} />
            </label>
            {s.needs.includes("born") && (
              <label className="w-[140px] text-[13px] text-ink-2">
                Year you were born
                <Input inputMode="numeric" autoComplete="off" value={born} onChange={(e) => setBorn(e.target.value)} />
              </label>
            )}
            <Button type="submit" primary disabled={!amount || !year || keep.isPending}>
              Show me when
            </Button>
          </div>
          {keep.isError && <ErrorText>{errorMessage(keep.error)}</ErrorText>}
        </form>
      </Card>
    </>
  );
}

function Filled({ plan }: { plan: Stop }) {
  const phone = useIsPhone();
  const toast = useToast();
  const [tried, setTried] = useState<Tried>({});
  const [chosen, setChosen] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [life, setLife] = useState<number | null>(null);
  const [lifeHover, setLifeHover] = useState<number | null>(null);
  const trying = Object.keys(tried).length > 0;
  const asked = trying || chosen != null;
  const got = useQuery({
    ...stopQuery({ ...tried, ...(chosen == null ? {} : { year: chosen }) }),
    enabled: asked,
    placeholderData: keepPreviousData,
  });
  const s = asked && got.data ? got.data : plan;
  const keep = useKeep(() => {
    setTried({});
    toast("Kept");
  });

  const spend = s.plan.spend!;
  // As far as a usual retirement, or a few years past the answer when that's later.
  const until = Math.max(s.born! + 67, (s.earliest ?? 0) + 3, s.this_year + 8);
  const options = s.options.filter((o) => o.year <= until);
  const answer = options.findIndex((o) => o.year === (chosen ?? s.earliest));
  const at = hover ?? (answer < 0 ? options.length - 1 : answer);
  const o = options[at];
  const enough = o.spend >= spend;
  const pick = (i: number) => {
    setHover(null);
    setLife(null);
    setChosen(options[i].year);
  };
  const away = s.earliest == null ? 0 : s.earliest - s.this_year;
  const pace = s.at_pace;

  return (
    <>
      <Head />
      <Card lit aria-label="When you could stop work">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
          <div aria-live="polite" aria-atomic="true">
            <div className="text-[14px] text-ink-2">You could stop work</div>
            <BigNumber>
              {s.earliest == null ? "Not yet in sight" : away ? `End of ${s.earliest}` : "This year"}
            </BigNumber>
            <div className="text-[14px] text-ink-3">
              {s.earliest == null
                ? `Not with ${money(spend)} a year to spend`
                : `At ${s.earliest - s.born!}, ${away ? `${years(away)} away, ` : ""}with ${money(spend)} a year to spend`}
            </div>
            {pace != null && (
              <div className="text-[14px] text-ink-3">
                At your pace:{" "}
                <span
                  className={pace === false ? "text-bad" : pace <= (s.earliest ?? Infinity) ? "text-good" : "text-bad"}
                >
                  {pace === false ? "not yet in sight" : pace === s.earliest ? "the same year" : `end of ${pace}`}
                </span>
              </div>
            )}
          </div>
          <div className="sm:text-right">
            <div className="text-[14px] text-ink-2">
              Stopping in {o.year}, at {o.age}, you could spend
            </div>
            <BigNumber size="md" className={enough ? "text-good" : undefined}>
              {money(whole(o.spend))}
            </BigNumber>
            <div className="text-[14px] text-ink-3">
              a year, {enough ? "enough" : `${money(whole(spend - o.spend))} short`}
            </div>
          </div>
        </div>
        <YearChart
          years={options.map((c) => c.year)}
          ahead={options.map((c) => c.year > s.this_year)}
          up={[
            { key: "enough", colour: ENOUGH, values: options.map((c) => (c.spend >= spend ? c.spend : 0)) },
            { key: "short", colour: SHORT, values: options.map((c) => (c.spend >= spend ? 0 : c.spend)) },
          ]}
          faint={options.map(() => spend)}
          at={at}
          onHover={setHover}
          onPick={pick}
          label="What you could spend a year, by the year you stop"
          describe={(i) =>
            `Stopping in ${options[i].year}, at ${options[i].age}: ${money(whole(options[i].spend))} a year, ${options[i].spend >= spend ? "enough" : "not enough"}`
          }
          compact={phone}
          size={[1240, 300]}
        />
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-ink-3">
          <span>Each bar: what you could spend a year if you stopped then</span>
          <Swatch colour={ENOUGH}>Enough</Swatch>
          <Swatch colour={SHORT}>Not enough yet</Swatch>
          <span className="inline-flex items-center gap-2">
            <i className="w-5 flex-none border-t-2 border-dashed border-ink-2" />
            What you&apos;d spend
          </span>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr] lg:items-start">
        {s.year != null ? (
          <Lasting s={s} life={life} hover={lifeHover} onHover={setLifeHover} onLife={setLife} phone={phone} />
        ) : (
          <Card>
            <CardHead title="How long the money lasts" />
            <p className="m-0 text-[14px] text-ink-2">Choose a year above to see how far the money would go.</p>
          </Card>
        )}
        <WhatIf
          plan={plan.plan}
          tried={tried}
          onChange={setTried}
          onKeep={() => keep.mutate(tried)}
          keeping={keep.isPending}
          error={keep.isError ? errorMessage(keep.error) : got.isError ? errorMessage(got.error) : undefined}
        />
      </div>
      <p className="m-0 text-[13px] text-ink-3">
        In today&apos;s money, so later years look smaller than on the sheet. Your home and other things aren&apos;t
        spent. Tax on selling investments and the Age Pension aren&apos;t counted, and super is taken to open at{" "}
        {SUPER_OPENS}. After {s.sheet_to}, nothing you own grows faster than the rate you set here. An estimate and
        general information, not advice.
      </p>
    </>
  );
}

const years = (k: number) => `${k} ${k === 1 ? "year" : "years"}`;
/** To the nearest $100: nobody plans a year to the dollar. */
const whole = (c: number) => Math.round(c / 10_000) * 10_000;

function Swatch({ colour, children }: { colour: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <i className="size-2.5 flex-none rounded-[3px]" style={{ background: colour }} />
      {children}
    </span>
  );
}

/** The money year by year, having stopped in the chosen one: saved up, then spent. */
function Lasting({
  s,
  life,
  hover,
  onHover,
  onLife,
  phone,
}: {
  s: Stop;
  life: number | null;
  hover: number | null;
  onHover: (i: number | null) => void;
  onLife: (year: number) => void;
  phone: boolean;
}) {
  const stopped = s.year!;
  // Opens on the year it runs out, or the one work stops in.
  const found = s.years.findIndex((c) => c.year === (life ?? s.runs_out ?? stopped));
  const at = hover != null && hover < s.years.length ? hover : Math.max(0, found);
  const y = s.years[at];
  // Running out can be a gap that ends when super opens, or for good.
  const back = s.runs_out != null && s.years.some((c) => c.year > s.runs_out! && !c.short);
  const said = (c: StopYear) =>
    c.short
      ? `${money(whole(c.short))} short that year`
      : c.year > stopped
        ? `${money(whole(c.drawn))} spent`
        : c.year === stopped
          ? "Work stops at the end of the year"
          : "Still working";
  return (
    <Card aria-label="How long the money lasts">
      <CardHead title={`Stopping at the end of ${stopped}`} />
      <div className={cn("text-[18px] font-semibold tracking-[-0.02em]", s.runs_out ? "text-bad" : "text-good")}>
        {s.runs_out == null
          ? `The money lasts to ${s.plan.until}`
          : back
            ? `Savings run out in ${s.runs_out}, before super opens`
            : `The money runs out in ${s.runs_out}, at ${s.runs_out - s.born!}`}
      </div>
      <YearChart
        years={s.years.map((c) => c.year)}
        ahead={s.years.map((c) => c.year > s.this_year)}
        up={[
          { key: "savings", colour: LOOK.bank.colour, values: s.years.map((c) => c.savings) },
          { key: "super", colour: LOOK.super.colour, values: s.years.map((c) => c.super) },
        ]}
        down={[{ key: "debts", colour: OWED_COLOUR, values: s.years.map((c) => c.debts) }]}
        at={at}
        onHover={onHover}
        onPick={(i) => {
          onHover(null);
          onLife(s.years[i].year);
        }}
        label="Savings and super by year"
        describe={(i) => {
          const c = s.years[i];
          return `${c.year}, at ${c.age}: ${money(c.savings)} savings, ${money(c.super)} super, ${money(c.debts)} owed. ${said(c)}`;
        }}
        compact={phone}
        size={[740, 270]}
      />
      <div className="flex flex-wrap gap-x-8 gap-y-2 text-[14px]" aria-live="polite">
        <span className="w-full">
          <b>
            {y.year}, at {y.age}
          </b>
          <span className={y.short ? "text-bad" : "text-ink-3"}> · {said(y)}</span>
        </span>
        <Swatch colour={LOOK.bank.colour}>
          Savings <b className="num">{money(y.savings)}</b>
        </Swatch>
        <Swatch colour={LOOK.super.colour}>
          Super <b className="num">{money(y.super)}</b>
          {y.age < SUPER_OPENS && <span className="text-ink-3">locked until {SUPER_OPENS}</span>}
        </Swatch>
        {y.debts > 0 && (
          <Swatch colour={OWED_COLOUR}>
            Owed <b className="num">{money(y.debts)}</b>
          </Swatch>
        )}
      </div>
      <p className="m-0 text-[13px] text-ink-3">
        Savings are your bank accounts, crypto and shares. Anything still owed is paid off from them when you stop.
      </p>
    </Card>
  );
}

function WhatIf({
  plan,
  tried,
  onChange,
  onKeep,
  keeping,
  error,
}: {
  plan: StopPlan;
  tried: Tried;
  onChange: (t: Tried) => void;
  onKeep: () => void;
  keeping: boolean;
  error?: string;
}) {
  const trying = Object.keys(tried).length > 0;
  const slider = (key: keyof StopPlan) => ({
    value: tried[key] ?? plan[key]!,
    was: plan[key],
    onChange: (v: number) => {
      const next = { ...tried };
      if (v === plan[key]) delete next[key];
      else next[key] = v;
      onChange(next);
    },
  });
  const rate = (v: number) => `${(v / 100).toFixed(1)}%`;
  return (
    <Card aria-label="What if">
      <CardHead
        title="What if"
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
        label="Spending a year"
        {...slider("spend")}
        {...reach(plan.spend!, 2_000_000, Math.max(20_000_000, plan.spend! * 2), 100_000)}
        show={money}
      />
      <Slider label="Money lasts to age" {...slider("until")} min={70} max={105} step={1} show={String} />
      <Slider
        label="Growth a year, once you stop"
        {...slider("growth_bp")}
        {...reach(plan.growth_bp, 0, 1000, 50)}
        show={rate}
      />
      <Slider
        label="Prices rise a year"
        {...slider("inflation_bp")}
        {...reach(plan.inflation_bp, 0, 600, 50)}
        show={rate}
      />
      <Button primary disabled={!trying || keeping} onClick={onKeep}>
        Keep these
      </Button>
      {error && <ErrorText>{error}</ErrorText>}
    </Card>
  );
}
