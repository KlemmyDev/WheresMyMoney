/**
 * The sheet as a picture: a column a year, what's owned stacked above the line and what's owed below it, with an
 * optional line across them (net worth). Years ahead are hatched. Hover reads a year out; a click or the arrow keys
 * choose one. Goals can have a strip of their own under the years: how far ahead of each it is, or behind, on its own
 * scale, since a gap that matters can be a sliver of the whole.
 */
import { useId, type KeyboardEvent } from "react";
import { short } from "~/features/sheet/api";

export type Series = { key: string; colour: string; values: number[] };

export function YearChart({
  years,
  ahead,
  up,
  down = [],
  line,
  faint,
  marks,
  gaps,
  at,
  onHover,
  onPick,
  label,
  describe,
  compact,
  size,
}: {
  years: number[];
  /** Whether each year is still ahead. */
  ahead: boolean[];
  up: Series[];
  down?: Series[];
  line?: number[];
  /** A dashed line to compare with. */
  faint?: (number | null)[];
  /** A mark across a year's bar: where it should be. */
  marks?: (number | null)[];
  /** How far past its goal each year is; less than nothing is behind, and null has no goal. */
  gaps?: (number | null)[];
  at: number;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
  label: string;
  describe: (i: number) => string;
  compact?: boolean;
  /** Its drawing size, for a card that isn't full width: [width, height]. */
  size?: [number, number];
}) {
  const id = useId();
  const [W, H, foot] = compact ? [338, 190, 24] : [...(size ?? [1240, 340]), 30];
  const n = years.length;
  const step = W / n;
  const wide = compact ? 26 : 40;
  const bar = step * (compact ? 0.8 : 0.72);
  const sum = (s: Series[], i: number) => s.reduce((t, r) => t + Math.max(r.values[i], 0), 0);
  const all = years.map((_, i) => i);
  const compared = (faint ?? []).flatMap((v, i) => (v == null ? [] : [{ v, i }]));
  const marked = (marks ?? []).filter((v) => v != null);
  const hi = Math.max(1, ...all.map((i) => sum(up, i)), ...(line ?? []), ...compared.map((c) => c.v), ...marked) * 1.04;
  const lo = Math.max(0, ...all.map((i) => sum(down, i)), ...[...(line ?? []), ...marked].map((v) => -v)) * 1.06;
  const y = (v: number) => 8 + ((hi - v) / (hi + lo)) * (H - foot - 8);
  const cx = (i: number) => i * step + step / 2;
  // On a narrow chart with many years, every other label.
  const every = Math.ceil(n / (compact ? 13 : W / 48));
  // With years left out there's no gap to spare, so the chosen one's neighbours make room for it.
  const labelled = (i: number) => i === at || (i % every === 0 && (every === 1 || Math.abs(i - at) * step > wide));
  const series = [
    ...up,
    ...down,
    ...(gaps
      ? [
          { key: "good", colour: "var(--color-good)" },
          { key: "bad", colour: "var(--color-bad)" },
        ]
      : []),
  ];
  const strip = gaps ? (compact ? 58 : 92) : 0;
  const goalLine = H + strip / 2;
  const widest = Math.max(1, ...(gaps ?? []).map((g) => Math.abs(g ?? 0)));
  const reach = strip / 2 - (compact ? 14 : 20);
  const fill = (s: Series, i: number) => (ahead[i] ? `url(#${id}-${s.key})` : s.colour);
  const stack = (s: Series[], i: number, sign: 1 | -1) =>
    s.map((r, k) => {
      const v = Math.max(r.values[i], 0);
      if (!v) return null;
      const from = sum(s.slice(0, k), i);
      const top = sign > 0 ? y(from + v) : y(-from) + 1;
      const height = Math.max(Math.abs(y(from + v) - y(from)) - 1, 0.8);
      return <rect key={r.key} x={cx(i) - bar / 2} y={top} width={bar} height={height} rx={3} fill={fill(r, i)} />;
    });
  const gapBar = (by: number | null, i: number) => {
    if (by == null) return null;
    const tall = by ? Math.max((Math.abs(by) / widest) * reach, 2) : 0;
    const good = by >= 0;
    // On a phone there's only room to say the chosen one.
    const said = !compact || i === at;
    return (
      <>
        {by ? (
          <rect
            x={cx(i) - bar / 2}
            y={good ? goalLine - tall : goalLine}
            width={bar}
            height={tall}
            rx={2}
            fill={ahead[i] ? `url(#${id}-${good ? "good" : "bad"})` : good ? "var(--color-good)" : "var(--color-bad)"}
          />
        ) : (
          <circle cx={cx(i)} cy={goalLine} r={compact ? 3 : 4} fill="var(--color-good)" />
        )}
        {said && (
          <text
            x={Math.min(Math.max(cx(i), 20), W - 20)}
            y={good ? goalLine - tall - 6 : goalLine + tall + (compact ? 12 : 15)}
            textAnchor="middle"
            fontSize={compact ? 11 : 12.5}
            fontWeight={i === at ? 600 : 400}
            fill={good ? "var(--color-good)" : "var(--color-bad)"}
          >
            {by ? `${by > 0 ? "+" : ""}${short(by)}` : "On it"}
          </text>
        )}
      </>
    );
  };
  const onKey = (e: KeyboardEvent) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: n - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    onPick(Math.min(n - 1, Math.max(0, to)));
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={years[0]}
      aria-valuemax={years[n - 1]}
      aria-valuenow={years[at]}
      aria-valuetext={describe(at)}
      onKeyDown={onKey}
      onPointerLeave={() => onHover(null)}
      className="rounded-xl outline-offset-4"
    >
      <svg viewBox={`0 0 ${W} ${H + strip}`} className="block h-auto w-full" aria-hidden>
        <defs>
          {series.map((s) => (
            <pattern
              key={s.key}
              id={`${id}-${s.key}`}
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="7" height="7" style={{ fill: s.colour, fillOpacity: 0.3 }} />
              <rect width="2.4" height="7" style={{ fill: s.colour, fillOpacity: 0.85 }} />
            </pattern>
          ))}
        </defs>
        {all.map((i) => (
          <g
            key={years[i]}
            className="cursor-pointer"
            onPointerEnter={(e) => e.pointerType === "mouse" && onHover(i)}
            onClick={() => onPick(i)}
          >
            <rect
              x={i * step}
              y={0}
              width={step}
              height={H + strip}
              rx={compact ? 7 : 10}
              fill={i === at ? "color-mix(in srgb, var(--color-accent-fill) 18%, transparent)" : "transparent"}
            />
            {stack(up, i, 1)}
            {stack(down, i, -1)}
            {labelled(i) && (
              <text
                x={Math.min(Math.max(cx(i), wide / 2), W - wide / 2)}
                y={H - 8}
                textAnchor="middle"
                fontSize={compact ? 11 : 13}
                fill={i === at ? "var(--color-ink)" : "var(--color-ink-3)"}
              >
                {compact ? `’${String(years[i]).slice(2)}` : years[i]}
              </text>
            )}
            {gaps && gapBar(gaps[i], i)}
          </g>
        ))}
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--color-line-2)" />
        {gaps && (
          <line
            x1={0}
            x2={W}
            y1={goalLine}
            y2={goalLine}
            className="pointer-events-none"
            stroke="var(--color-ink-3)"
            strokeDasharray="3 5"
          />
        )}
        {compared.length > 0 && (
          <path
            d={compared.map(({ v, i }, n) => `${n ? "L" : "M"}${cx(i).toFixed(1)} ${y(v).toFixed(1)}`).join("")}
            className="pointer-events-none"
            fill="none"
            stroke="var(--color-ink)"
            strokeOpacity={0.6}
            strokeWidth={2}
            strokeDasharray="5 6"
          />
        )}
        {marks?.map(
          (v, i) =>
            v != null && (
              <rect
                key={years[i]}
                className="pointer-events-none"
                x={cx(i) - step * 0.46}
                y={y(v) - 2}
                width={step * 0.92}
                height={4}
                rx={2}
                fill="var(--color-ink)"
                stroke="var(--color-tile)"
                strokeWidth={1.5}
              />
            ),
        )}
        {line && (
          <g className="pointer-events-none">
            <path
              d={line.map((v, i) => `${i ? "L" : "M"}${cx(i).toFixed(1)} ${y(v).toFixed(1)}`).join("")}
              fill="none"
              stroke="var(--color-ink)"
              strokeWidth={2.4}
              strokeLinejoin="round"
            />
            {line.map((v, i) => (
              <circle
                key={years[i]}
                cx={cx(i)}
                cy={y(v)}
                r={(i === at ? 5.5 : 3) * (compact ? 0.7 : 1)}
                fill="var(--color-ink)"
              />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}
