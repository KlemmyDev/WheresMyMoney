/**
 * The loan falling and the money against it rising, to where they meet. The space between is what costs interest:
 * solid up to now, hatched ahead. A what-if draws over a faint copy of the plan. Hover reads a year out; a click or
 * the arrow keys choose one.
 */
import { useId, type KeyboardEvent } from "react";
import { LOOK, OWED_COLOUR, type OffsetYear } from "~/features/sheet/api";

const SAVED = LOOK.bank.colour;

export function MeetChart({
  years,
  plan,
  at,
  onHover,
  onPick,
  describe,
  compact,
}: {
  years: OffsetYear[];
  /** The plan itself, while a what-if is being tried. */
  plan?: OffsetYear[];
  at: number;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
  describe: (i: number) => string;
  compact?: boolean;
}) {
  const id = useId();
  const [W, H, foot] = compact ? [338, 210, 24] : [1240, 330, 30];
  const n = years.length;
  const step = W / n;
  const hi = Math.max(1, ...[...years, ...(plan ?? [])].flatMap((y) => [y.loan, y.against])) * 1.08;
  const y = (v: number) => 8 + ((hi - Math.max(v, 0)) / hi) * (H - foot - 8);
  const cx = (i: number) => i * step + step / 2;
  const pt = (i: number, v: number) => `${cx(i).toFixed(1)} ${y(v).toFixed(1)}`;
  const path = (of: (y: OffsetYear) => number, from: number, to: number, list = years) =>
    list
      .slice(from, to + 1)
      .map((c, k) => `${k ? "L" : "M"}${pt(from + k, of(c))}`)
      .join("");
  const now = Math.max(
    0,
    years.findLastIndex((c) => c.when !== "ahead"),
  );
  // Where the lines cross, between the last uncovered year and the first covered one.
  const crosses = (a: OffsetYear, b: OffsetYear) => a.effective > 0 && b.effective <= 0;
  const cross = (i: number) => {
    const [a, b] = [years[i], years[i + 1]];
    const t = a.effective / (a.effective - b.effective);
    return { x: cx(i) + step * t, y: y(a.loan + (b.loan - a.loan) * t) };
  };
  const gaps = years.slice(0, -1).map((a, i) => {
    const b = years[i + 1];
    if (a.effective <= 0 && b.effective <= 0) return null;
    const m = crosses(a, b) || crosses(b, a) ? cross(i) : null;
    const mid = m && `${m.x.toFixed(1)} ${m.y.toFixed(1)}`;
    const d = !m
      ? `M${pt(i, a.loan)}L${pt(i + 1, b.loan)}L${pt(i + 1, b.against)}L${pt(i, a.against)}Z`
      : a.effective > 0
        ? `M${pt(i, a.loan)}L${mid}L${pt(i, a.against)}Z`
        : `M${mid}L${pt(i + 1, b.loan)}L${pt(i + 1, b.against)}Z`;
    return <path key={a.year} d={d} fill={i < now ? OWED_COLOUR : `url(#${id})`} fillOpacity={i < now ? 0.22 : 1} />;
  });
  const meetAt = years.findIndex((a, i) => i >= now && i < n - 1 && crosses(a, years[i + 1]));
  const meet = meetAt >= 0 ? cross(meetAt) : null;
  const every = Math.ceil(n / (compact ? 13 : 26));
  const onKey = (e: KeyboardEvent) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: n - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    onPick(Math.min(n - 1, Math.max(0, to)));
  };
  const lines = [
    { key: "loan", colour: OWED_COLOUR, of: (c: OffsetYear) => c.loan },
    { key: "against", colour: SAVED, of: (c: OffsetYear) => c.against },
  ];
  const thick = compact ? 2.4 : 3;
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="The home loan and the money against it, by year"
      aria-valuemin={years[0].year}
      aria-valuemax={years[n - 1].year}
      aria-valuenow={years[at].year}
      aria-valuetext={describe(at)}
      onKeyDown={onKey}
      onPointerLeave={() => onHover(null)}
      className="rounded-xl outline-offset-4"
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" aria-hidden>
        <defs>
          <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" style={{ fill: OWED_COLOUR, fillOpacity: 0.08 }} />
            <rect width="2" height="7" style={{ fill: OWED_COLOUR, fillOpacity: 0.32 }} />
          </pattern>
        </defs>
        {years.map((c, i) => (
          <g
            key={c.year}
            className="cursor-pointer"
            onPointerEnter={(e) => e.pointerType === "mouse" && onHover(i)}
            onClick={() => onPick(i)}
          >
            <rect
              x={i * step}
              y={0}
              width={step}
              height={H}
              rx={compact ? 7 : 10}
              fill={i === at ? "color-mix(in srgb, var(--color-accent-fill) 18%, transparent)" : "transparent"}
            />
            {(i % every === 0 || i === at) && (
              <text
                x={cx(i)}
                y={H - 8}
                textAnchor="middle"
                fontSize={compact ? 11 : 13}
                fill={i === at ? "var(--color-ink)" : "var(--color-ink-3)"}
              >
                {compact ? `’${String(c.year).slice(2)}` : c.year}
              </text>
            )}
          </g>
        ))}
        <g className="pointer-events-none" fill="none" strokeLinejoin="round" strokeLinecap="round">
          {gaps}
          <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--color-line-2)" />
          {plan &&
            lines.map((l) => (
              <path key={l.key} d={path(l.of, 0, n - 1, plan)} stroke={l.colour} strokeOpacity={0.35} strokeWidth={2} />
            ))}
          {lines.map((l) => (
            <g key={l.key} stroke={l.colour} strokeWidth={thick}>
              <path d={path(l.of, 0, now)} />
              <path d={path(l.of, now, n - 1)} strokeDasharray={compact ? "5 5" : "8 7"} />
              <circle cx={cx(at)} cy={y(l.of(years[at]))} r={compact ? 4 : 6} fill={l.colour} stroke="none" />
            </g>
          ))}
          {meet && (
            <circle
              cx={meet.x}
              cy={meet.y}
              r={compact ? 6 : 9}
              fill="var(--color-tile)"
              stroke="var(--color-good)"
              strokeWidth={thick}
            />
          )}
        </g>
      </svg>
    </div>
  );
}
