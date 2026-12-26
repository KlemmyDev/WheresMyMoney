/** A figure to drag, for trying something out. */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  show,
  onChange,
  was,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
  onChange: (v: number) => void;
  /** What it is on the sheet, shown once it's been moved. */
  was?: number;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex justify-between gap-3 text-[14px]">
        <span className="text-ink-2">{label}</span>
        <span>
          {was != null && was !== value && <span className="num mr-2.5 text-ink-3">was {show(was)}</span>}
          <b className="num">{show(value)}</b>
        </span>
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

/** A slider's ends and step, set so that its steps land on `base` and it always reaches that far. */
export function reach(base: number, lo: number, hi: number, step: number) {
  return {
    min: base - Math.max(0, Math.floor((base - lo) / step)) * step,
    max: base + Math.max(0, Math.ceil((hi - base) / step)) * step,
    step,
  };
}
