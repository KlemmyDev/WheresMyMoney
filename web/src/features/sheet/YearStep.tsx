/** One year at a time: an arrow either side of whatever names the year. */
import type { ReactNode } from "react";
import { Button } from "~/features/common/ui";

export function YearStep({
  onBack,
  onNext,
  children,
}: {
  onBack?: () => void;
  onNext?: () => void;
  children: ReactNode;
}) {
  const arrow = (d: string, label: string, go?: () => void) => (
    <Button aria-label={label} disabled={!go} onClick={go} className="size-11 flex-none px-0">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d={d} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Button>
  );
  return (
    <div className="flex items-center gap-2">
      {arrow("M15 6l-6 6 6 6", "Year before", onBack)}
      <div className="min-w-0 flex-1 text-center">{children}</div>
      {arrow("M9 6l6 6-6 6", "Year after", onNext)}
    </div>
  );
}
