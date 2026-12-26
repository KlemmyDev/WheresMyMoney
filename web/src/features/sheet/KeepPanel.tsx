/**
 * Keeping a what-if: either its changes go on the balance sheet, or the sheet stays as it is and where it lands becomes
 * the goals. What will change is listed first, and either can be undone straight after.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { errorMessage } from "~/features/common/api";
import { Card, ChoiceChip } from "~/features/common/ds";
import { EditPanel } from "~/features/common/entity";
import { money } from "~/features/common/format";
import { useToast } from "~/features/common/overlay";
import { Button, ErrorText } from "~/features/common/ui";
import { keepLookQuery, percent, useSheetChange, type Sheet, type SheetTry } from "~/features/sheet/api";

export type KeptAs = "sheet" | "goals";

/** The bank items extra savings could go in: the ones offsetting the loan when there's one, since that's what was tried. */
function accountsFor(sheet: Sheet) {
  const loan = sheet.rows.some((r) => r.kind === "loan" && (!r.ended || r.ended > sheet.this_year));
  return sheet.rows
    .filter((r) => r.kind === "bank" && !r.ended && (!loan || r.offsets > 0))
    .sort((a, b) => b.offsets - a.offsets);
}

type Line = { key: string; name: string; was: string; now: string };

/** What would change on the sheet, in words. */
function changes(sheet: Sheet, t: SheetTry): Line[] {
  return t.rows.flatMap((c) => {
    const r = sheet.rows.find((x) => x.id === c.id);
    if (!r) return [];
    const lines: Line[] = [];
    if (c.planned != null) {
      const typed = sheet.years.filter((y) => y.when === "ahead" && y.typed.includes(r.id));
      const plan = typed[typed.length - 1];
      lines.push({
        key: `${r.id}-planned`,
        name: `${r.name}, ${r.owed ? "owing" : "worth"} in ${plan?.year}`,
        was: money(plan?.values[r.id]),
        now: money(c.planned),
      });
    }
    if (c.rate_bp != null)
      lines.push({
        key: `${r.id}-rate`,
        name: `${r.name}, ${r.owed ? "interest" : "growth"}`,
        was: percent(r.rate_bp),
        now: percent(c.rate_bp),
      });
    if (c.yearly != null)
      lines.push({
        key: `${r.id}-yearly`,
        name: `${r.name}, ${r.owed ? "repaid" : "added"} a year`,
        was: money(r.yearly),
        now: money(c.yearly),
      });
    return lines;
  });
}

const list = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export function KeepPanel({
  sheet,
  change,
  onClose,
  onKept,
}: {
  sheet: Sheet;
  change: SheetTry;
  onClose: () => void;
  onKept: (as: KeptAs) => void;
}) {
  const [as, setAs] = useState<KeptAs>("sheet");
  const accounts = accountsFor(sheet);
  const [account, setAccount] = useState(accounts[0]?.id ?? null);
  const into = change.extra ? account : null;
  const look = useQuery({ ...keepLookQuery(change, into), enabled: as === "goals" });
  const save = useSheetChange(() => onKept(as));
  const lines = changes(sheet, change);
  const name = accounts.find((a) => a.id === account)?.name;
  if (change.extra)
    lines.push({
      key: "extra",
      name: name ? `${name}, extra a year` : "Extra savings, a new item",
      was: money(0),
      now: money(change.extra),
    });
  const g = look.data;
  return (
    <EditPanel
      open
      onClose={onClose}
      title="Keep this what-if"
      saveLabel={as === "sheet" ? "Put on the sheet" : "Set goals"}
      saving={save.isPending}
      canSave={as === "sheet" || !!g}
      error={save.isError ? errorMessage(save.error) : undefined}
      onSave={() => save.mutate({ method: "POST", path: "sheet/keep", body: { ...change, into, as } })}
    >
      <div role="group" aria-label="How to keep it" className="flex flex-wrap gap-2">
        <ChoiceChip pressed={as === "sheet"} onClick={() => setAs("sheet")}>
          Change the sheet
        </ChoiceChip>
        <ChoiceChip pressed={as === "goals"} onClick={() => setAs("goals")}>
          Set as goals
        </ChoiceChip>
      </div>
      {change.extra > 0 && accounts.length > 1 && (
        <div className="flex flex-col gap-2">
          <span className="text-[14px] text-ink-2">Where would the extra {money(change.extra)} a year go?</span>
          <div role="group" aria-label="Where the extra goes" className="flex flex-wrap gap-2">
            {accounts.map((a) => (
              <ChoiceChip key={a.id} pressed={a.id === account} onClick={() => setAccount(a.id)}>
                {a.name}
              </ChoiceChip>
            ))}
          </div>
        </div>
      )}
      {as === "sheet" ? (
        <>
          <table className="w-full max-w-[640px] border-collapse text-[14px]">
            <thead>
              <tr className="text-left text-[13px] text-ink-3">
                <th className="py-1.5 pr-3 font-normal">What changes</th>
                <th className="py-1.5 pr-3 text-right font-normal">Now</th>
                <th className="py-1.5 text-right font-normal">Becomes</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key} className="border-t border-line">
                  <td className="py-2 pr-3">{l.name}</td>
                  <td className="num py-2 pr-3 text-right text-ink-3">{l.was}</td>
                  <td className="num py-2 text-right font-semibold">{l.now}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="m-0 text-[13px] text-ink-3">
            From next year on. {change.extra > 0 && name && `${name}'s planned balances go up to match. `}Your goals
            stay as they are.
          </p>
        </>
      ) : look.isError ? (
        <ErrorText>{errorMessage(look.error)}</ErrorText>
      ) : (
        <div className="min-h-12 text-[14px] text-ink-2">
          {g && (
            <>
              <p className="m-0">
                Sets goals for <b className="text-ink">{list(["net worth", ...g.items])}</b>, {g.first} to {g.last}, at
                where this what-if lands. The sheet stays as it is.
              </p>
              {g.replaces > 0 && (
                <p className="m-0 mt-1.5 text-bad">
                  Replaces {g.replaces} {g.replaces === 1 ? "goal" : "goals"} you already have.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </EditPanel>
  );
}

/** Said once it's kept, with the way back. */
export function Kept({ as, onUndone }: { as: KeptAs; onUndone: () => void }) {
  const toast = useToast();
  const undo = useSheetChange(() => {
    toast("Put back how it was");
    onUndone();
  });
  return (
    <Card className="flex-row flex-wrap items-center justify-between gap-3" aria-label="Kept">
      <span role="status" className="text-[14px]">
        {as === "sheet" ? "On the sheet now." : "Set as your goals."}{" "}
        <Link to={as === "sheet" ? "/" : "/goals"} className="font-semibold text-teal no-underline">
          {as === "sheet" ? "See the balance sheet" : "See your goals"}
        </Link>
      </span>
      <Button disabled={undo.isPending} onClick={() => undo.mutate({ method: "POST", path: "sheet/keep/undo" })}>
        Undo
      </Button>
      {undo.isError && <ErrorText>{errorMessage(undo.error)}</ErrorText>}
    </Card>
  );
}
