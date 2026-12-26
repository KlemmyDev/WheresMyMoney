/** What the years ahead are worked out from: each row's growth or interest, and what's added or repaid a year. */
import { useState } from "react";
import { errorMessage } from "~/features/common/api";
import { EditPanel } from "~/features/common/entity";
import { editable, parseMoney } from "~/features/common/format";
import { useToast } from "~/features/common/overlay";
import { Input } from "~/features/common/ui";
import { LOOK, useSheetChange, type Sheet, type SheetRow } from "~/features/sheet/api";

type Draft = { rate: string; yearly: string; from: string };
const draftOf = (r: SheetRow): Draft => ({
  rate: String(r.rate_bp / 100),
  yearly: editable(r.yearly).replace(/\.00$/, ""),
  from: r.yearly_from ? String(r.yearly_from) : "",
});

/** "6.04" or "6.04%" as basis points; null if it isn't a rate. */
function parseRate(text: string): number | null {
  const t = text.replace(/[%\s]/g, "").replace(/^−/, "-");
  return /^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t) ? Math.round(Number(t) * 100) : null;
}

export function AssumePanel({ sheet, open, onClose }: { sheet: Sheet; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const last = String(sheet.years[sheet.years.length - 1].year);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [until, setUntil] = useState(last);
  const done = () => {
    setDrafts({});
    onClose();
  };
  const save = useSheetChange(() => {
    toast("Saved. Every year ahead is worked out again");
    done();
  });
  const rows = sheet.rows.map((r) => {
    const d = drafts[r.id] ?? draftOf(r);
    const from = d.from.trim() ? (/^\d{4}$/.test(d.from.trim()) ? Number(d.from) : undefined) : null;
    return { r, d, rate: parseRate(d.rate), yearly: parseMoney(d.yearly || "0"), from };
  });
  const bad = rows.find((x) => x.rate == null || x.yearly == null || x.from === undefined);
  const badUntil = !/^\d{4}$/.test(until.trim());
  const edit = (r: SheetRow, d: Draft, part: Partial<Draft>) => setDrafts((s) => ({ ...s, [r.id]: { ...d, ...part } }));
  return (
    <EditPanel
      open={open}
      onClose={() => {
        setUntil(last);
        save.reset();
        done();
      }}
      title="What we assume"
      saving={save.isPending}
      canSave={!bad && !badUntil}
      error={
        bad
          ? `${bad.r.name}: one of its figures isn't a number yet.`
          : badUntil
            ? "Type the last year to show, like 2040."
            : save.isError
              ? errorMessage(save.error)
              : undefined
      }
      onSave={() =>
        save.mutate({
          method: "PUT",
          path: "sheet/rules",
          body: {
            last_year: Number(until),
            rows: rows.map((x) => ({ id: x.r.id, rate_bp: x.rate, yearly: x.yearly, yearly_from: x.from })),
          },
        })
      }
    >
      <p className="m-0 text-[14px] text-ink-2">
        These fill in the years ahead. A figure typed for a year is used instead. General information, not advice.
      </p>
      <div className="flex flex-col">
        {rows.map(({ r, d }) => (
          <fieldset
            key={r.id}
            className="m-0 grid grid-cols-3 gap-x-3 gap-y-1.5 border-0 border-b border-line p-0 py-3 sm:grid-cols-[1fr_130px_160px_130px] sm:items-end"
          >
            <legend className="sr-only">{r.name}</legend>
            <span
              aria-hidden
              className="col-span-3 flex items-center gap-2 font-semibold sm:col-span-1 sm:min-h-[46px]"
            >
              <i className="size-2.5 flex-none rounded-[3px]" style={{ background: LOOK[r.kind].colour }} />
              {r.name}
            </span>
            <label className="text-[12px] text-ink-3">
              {r.owed ? "Interest %" : "Growth %"}
              <Input inputMode="decimal" value={d.rate} onChange={(e) => edit(r, d, { rate: e.target.value })} />
            </label>
            <label className="text-[12px] text-ink-3">
              {r.owed ? "Repaid a year" : "Added a year"}
              <Input inputMode="decimal" value={d.yearly} onChange={(e) => edit(r, d, { yearly: e.target.value })} />
            </label>
            <label className="text-[12px] text-ink-3">
              Starting in
              <Input
                inputMode="numeric"
                placeholder="Now"
                value={d.from}
                onChange={(e) => edit(r, d, { from: e.target.value })}
              />
            </label>
          </fieldset>
        ))}
      </div>
      <label className="max-w-[160px] text-[13px] text-ink-2">
        Show years up to
        <Input inputMode="numeric" value={until} onChange={(e) => setUntil(e.target.value)} />
      </label>
    </EditPanel>
  );
}
