/**
 * Something on the sheet: adding it, changing it, and taking it off. Something sold or paid off finishes from a year
 * and keeps its past; something that shouldn't be there goes from every year. Both can be undone.
 */
import { useState, type ReactNode } from "react";
import { errorMessage } from "~/features/common/api";
import { ChoiceChip } from "~/features/common/ds";
import { EditPanel, QuietButton } from "~/features/common/entity";
import { parseMoney } from "~/features/common/format";
import { useToast } from "~/features/common/overlay";
import { Input, Switch } from "~/features/common/ui";
import {
  LOOK,
  OWED,
  OWNED,
  parseRate,
  plain,
  useSheetChange,
  type Kind,
  type Sheet,
  type SheetRow,
} from "~/features/sheet/api";

/** What the panel is open on: a new thing owned or owed, or an item's id. */
export type ItemOpen = "own" | "owe" | number | null;

export function ItemPanel({ sheet, open, onClose }: { sheet: Sheet; open: ItemOpen; onClose: () => void }) {
  const row = typeof open === "number" ? sheet.rows.find((r) => r.id === open) : undefined;
  if (open == null || (typeof open === "number" && !row)) return null;
  return <ItemForm key={open} sheet={sheet} row={row} owe={row ? row.owed : open === "owe"} onClose={onClose} />;
}

function ItemForm({ sheet, row, owe, onClose }: { sheet: Sheet; row?: SheetRow; owe: boolean; onClose: () => void }) {
  const toast = useToast();
  const now = sheet.this_year;
  const [owed, setOwed] = useState(owe);
  const [name, setName] = useState(row?.name ?? "");
  const [kind, setKind] = useState<Kind | null>(row?.kind ?? null);
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState(row ? String(row.rate_bp / 100) : "");
  const [yearly, setYearly] = useState(row?.yearly ? plain(row.yearly) : "");
  const [from, setFrom] = useState(row?.yearly_from ? String(row.yearly_from) : "");
  const [offsets, setOffsets] = useState(row ? row.offsets > 0 : false);
  const [gone, setGone] = useState(String(row?.ended ?? now));
  const [tried, setTried] = useState(false);

  const save = useSheetChange();
  const undo = useSheetChange();
  const send = (body: unknown, said: string, back?: { id: number; body: unknown }) =>
    save.mutate(
      row ? { method: "PUT", path: `sheet/rows/${row.id}`, body } : { method: "POST", path: "sheet/rows", body },
      {
        onSuccess: () => {
          toast(
            said,
            back &&
              (() =>
                undo.mutate(
                  { method: "PUT", path: `sheet/rows/${back.id}`, body: back.body },
                  { onError: (e) => toast(errorMessage(e)) },
                )),
          );
          onClose();
        },
      },
    );

  const rateBp = parseRate(rate || "0");
  const yearlyC = parseMoney(yearly || "0");
  const amountC = parseMoney(amount);
  const isYear = (t: string) => /^\d{4}$/.test(t.trim());
  const wrong = !name.trim()
    ? "Give it a name."
    : !kind
      ? "Choose what kind of thing it is."
      : !row && amountC == null
        ? `Type what it is in ${now}, or 0.`
        : rateBp == null
          ? `${owed ? "Interest" : "Growth"} should be a percentage, like 5.5.`
          : yearlyC == null
            ? `${owed ? "Repaid" : "Added"} a year isn't a number yet.`
            : from.trim() && !isYear(from)
              ? "Starting in should be a year."
              : null;
  const submit = () => {
    setTried(true);
    if (wrong) return;
    const body = {
      name: name.trim(),
      kind,
      rate_bp: rateBp,
      yearly: yearlyC,
      yearly_from: from.trim() ? Number(from) : null,
      // An offset account stays one; anything else just counts towards the offset, or doesn't.
      offsets: kind === "bank" && offsets ? row?.offsets || 1 : 0,
    };
    if (row) send(body, `Saved ${name.trim()}`);
    else send({ ...body, amount: amountC }, `Added ${name.trim()}`);
  };
  const hasLoan = sheet.rows.some((r) => r.kind === "loan");
  const hasPast = !!row && sheet.years.some((y) => y.year < now && y.values[row.id]);

  return (
    <EditPanel
      open
      onClose={onClose}
      title={row ? `Change ${row.name}` : "Add an item"}
      onSave={submit}
      saveLabel={row ? "Save" : "Add it"}
      saving={save.isPending}
      error={tried && wrong ? wrong : save.isError ? errorMessage(save.error) : undefined}
    >
      {!row && (
        <div role="group" aria-label="Owned or owed" className="flex flex-wrap gap-2">
          <ChoiceChip pressed={!owed} onClick={() => (setOwed(false), setKind(null))}>
            Something we own
          </ChoiceChip>
          <ChoiceChip pressed={owed} onClick={() => (setOwed(true), setKind(null))}>
            Something we owe
          </ChoiceChip>
        </div>
      )}
      <div role="group" aria-label="What kind of thing" className="flex flex-wrap gap-2">
        {(owed ? OWED : OWNED).map((k) => (
          <ChoiceChip key={k} g={LOOK[k].g} tone={LOOK[k].tone} pressed={kind === k} onClick={() => setKind(k)}>
            {LOOK[k].name}
          </ChoiceChip>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Named label="Name">
          <Input
            className="font-sans"
            maxLength={40}
            autoComplete="off"
            placeholder={owed ? "Car loan" : "Car"}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Named>
        {!row && (
          <Named label={owed ? `Owing in ${now}` : `Worth in ${now}`}>
            <Input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Named>
        )}
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Named label={owed ? "Interest %" : "Growth %"}>
          <Input inputMode="decimal" placeholder="0" value={rate} onChange={(e) => setRate(e.target.value)} />
        </Named>
        <Named label={owed ? "Repaid a year" : "Added a year"}>
          <Input inputMode="decimal" placeholder="0" value={yearly} onChange={(e) => setYearly(e.target.value)} />
        </Named>
        <Named label="Starting in">
          <Input inputMode="numeric" placeholder="Now" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Named>
      </div>
      {!owed && <p className="m-0 -mt-2 text-[13px] text-ink-3">For something that loses value, type −10.</p>}
      {kind === "bank" && hasLoan && (
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span id="item-offsets">Offsets the home loan</span>
          <Switch labelledBy="item-offsets" checked={offsets} onChange={setOffsets} />
        </div>
      )}
      {row && (
        <div className="flex flex-col gap-1 border-t border-line pt-3">
          <div className="font-semibold">Take it off the sheet</div>
          {row.ended ? (
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="text-[14px] text-ink-2">Finished from {row.ended}.</span>
              <QuietButton
                disabled={save.isPending}
                onClick={() => send({ ended: null }, `${row.name} is back`, { id: row.id, body: { ended: row.ended } })}
              >
                Bring it back
              </QuietButton>
            </div>
          ) : (
            hasPast && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <label htmlFor="item-gone" className="text-[14px] text-ink-2">
                  Sold, closed or paid off. Keep its past, and finish it from
                </label>
                <Input
                  id="item-gone"
                  inputMode="numeric"
                  className="w-20 text-center"
                  value={gone}
                  onChange={(e) => setGone(e.target.value)}
                />
                <QuietButton
                  danger
                  disabled={save.isPending || !isYear(gone)}
                  onClick={() =>
                    send({ ended: Number(gone) }, `${row.name} finishes from ${gone.trim()}`, {
                      id: row.id,
                      body: { ended: null },
                    })
                  }
                >
                  Finish it
                </QuietButton>
              </div>
            )
          )}
          <div className="-ml-2">
            <QuietButton
              danger
              disabled={save.isPending}
              onClick={() => send({ removed: true }, `Removed ${row.name}`, { id: row.id, body: { removed: false } })}
            >
              Remove it from every year
            </QuietButton>
          </div>
        </div>
      )}
    </EditPanel>
  );
}

function Named({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col justify-end gap-1 text-[12px] text-ink-3">
      {label}
      {children}
    </label>
  );
}

/** What's been removed, and a way to put it back. */
export function Removed({ sheet }: { sheet: Sheet }) {
  const toast = useToast();
  const back = useSheetChange();
  if (!sheet.removed.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 px-1 text-[14px] text-ink-3">
      <span>Removed</span>
      {sheet.removed.map((r) => (
        <span key={r.id} className="inline-flex items-center">
          {r.name}
          <QuietButton
            disabled={back.isPending}
            onClick={() =>
              back.mutate(
                { method: "PUT", path: `sheet/rows/${r.id}`, body: { removed: false } },
                {
                  onSuccess: () => toast(`${r.name} is back on the sheet`),
                  onError: (e) => toast(errorMessage(e)),
                },
              )
            }
          >
            Put back
          </QuietButton>
        </span>
      ))}
    </div>
  );
}
