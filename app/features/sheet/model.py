"""
The yearly balance sheet's sums: plain functions from rows and typed figures to every year's column.

A figure typed for a year always wins. A year without one is worked out from the year before by the row's own rule:

- Something owned: last year's figure plus what's added, then the year's growth on both.
- The home loan: last year's balance, plus interest on the part the offsetting accounts didn't cover at the end of
  last year, less the year's repayments. Never below nothing.
- Any other debt: the same, with nothing offsetting it.

What's added (or repaid) can start in a later year (`yearly_from`). Before a row's first typed figure it's nothing, and
so it is from the year it `ended`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

ASSETS = ("home", "super", "bank", "crypto", "shares", "other")
DEBTS = ("loan", "debt")
KINDS = ASSETS + DEBTS
LIQUID = ("bank", "crypto", "shares")

# How a bank row sits against the home loan: not at all, counted, or the offset account itself (whose balance alone
# is the "offset %", as long as it holds something).
NOT_OFFSETTING, OFFSETTING, OFFSET_ACCOUNT = 0, 1, 2


@dataclass
class Row:
    id: int
    name: str
    kind: str
    rate_bp: int = 0
    yearly: int = 0
    yearly_from: int | None = None
    offsets: int = NOT_OFFSETTING
    ended: int | None = None
    typed: dict[int, int] = field(default_factory=dict)

    @property
    def owed(self) -> bool:
        return self.kind in DEBTS

    def over(self, year: int) -> bool:
        return self.ended is not None and year >= self.ended

    def adds(self, year: int) -> int:
        return self.yearly if self.yearly_from is None or year >= self.yearly_from else 0


def project(rows: list[Row], first: int, last: int) -> dict[int, list[int]]:
    """Every row's figure for each year from `first` to `last`, in cents."""
    years = range(first, last + 1)
    exact: dict[int, list[float]] = {}
    for r in (r for r in rows if not r.owed):
        out: list[float] = []
        for y in years:
            if r.over(y):
                out.append(0.0)
            elif y in r.typed:
                out.append(r.typed[y])
            elif not out or not any(t < y for t in r.typed):
                out.append(0.0)
            else:
                out.append((out[-1] + r.adds(y)) * (1 + r.rate_bp / 10000))
        exact[r.id] = out
    # Each loan is offset by what's left after the one before it.
    cover = [sum(exact[r.id][n] for r in rows if not r.owed and r.offsets) for n in range(len(years))]
    for r in (r for r in rows if r.owed):
        out = []
        for n, y in enumerate(years):
            if r.over(y):
                out.append(0.0)
            elif y in r.typed:
                out.append(r.typed[y])
            elif not out or not any(t < y for t in r.typed):
                out.append(0.0)
            else:
                covered = cover[n - 1] if r.kind == "loan" else 0.0
                interest = max(out[-1] - covered, 0.0) * r.rate_bp / 10000
                out.append(max(out[-1] + interest - r.adds(y), 0.0))
        exact[r.id] = out
        if r.kind == "loan":
            cover = [max(c - v, 0.0) for c, v in zip(cover, out, strict=True)]
    return {i: [round(v) for v in values] for i, values in exact.items()}


def columns(rows: list[Row], first: int, last: int, this_year: int, born: int | None) -> list[dict[str, Any]]:
    """Each year's column: every row's figure, whether it was typed, and the totals below."""
    figures = project(rows, first, last)
    out: list[dict[str, Any]] = []
    for n, year in enumerate(range(first, last + 1)):
        at = {r.id: figures[r.id][n] for r in rows}

        def total(kinds: tuple[str, ...], at: dict[int, int] = at) -> int:
            return sum(at[r.id] for r in rows if r.kind in kinds)

        assets, debts, loan = total(ASSETS), total(DEBTS), total(("loan",))
        net = assets - debts
        offsetting = sum(at[r.id] for r in rows if not r.owed and r.offsets)
        account = sum(at[r.id] for r in rows if not r.owed and r.offsets == OFFSET_ACCOUNT)
        before = out[-1]["net"] if out else None
        out.append(
            {
                "year": year,
                "when": "past" if year < this_year else "now" if year == this_year else "ahead",
                "age": year - born if born else None,
                "values": {str(i): v for i, v in at.items()},
                "typed": [r.id for r in rows if year in r.typed and not r.over(year)],
                "groups": {k: total((k,)) for k in KINDS},
                "assets": assets,
                "debts": debts,
                "net": net,
                "growth": net - before if before is not None else None,
                "growth_pct": (net - before) / before if before is not None and before > 0 else None,
                "liquid": total(LIQUID),
                "crypto_pct": at_ratio(total(("crypto",)), net),
                "offset_pct": at_ratio(account or offsetting, loan),
                # What's left of the loan once the offsetting money is taken off: below nothing when it's more.
                "effective_mortgage": loan - offsetting if loan or offsetting else None,
            }
        )
    return out


def at_ratio(part: int, whole: int) -> float | None:
    return part / whole if whole > 0 else None
