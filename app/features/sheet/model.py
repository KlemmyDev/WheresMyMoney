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

import datetime as dt
from dataclasses import dataclass, field, replace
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


def unchanged(rows: list[Row], row_id: int, goals: dict[int, int], first: int, last: int, start: int) -> dict[int, int]:
    """Where a row ends each year from `start` if nothing changes: its growth or interest, and what's already being
    added or repaid. Each year carries on from the one before, or from that year's goal when the goal is the better."""
    row = next(r for r in rows if r.id == row_id)
    others = [r for r in rows if r.id != row_id]
    typed = dict(row.typed)
    out: dict[int, int] = {}
    for y in range(start, last + 1):
        out[y] = project([*others, replace(row, typed=typed)], first, y)[row_id][-1]
        goal = goals.get(y)
        if goal is not None and (goal < out[y] if row.owed else goal > out[y]):
            typed[y] = goal
    return out


def what_if(
    rows: list[Row], first: int, last: int, this_year: int, changes: dict[int, dict[str, int]], extra: int = 0
) -> list[Row]:
    """The rows with some of their rules changed from next year: {row id: {"rate_bp", "yearly", "planned"}}, where
    `planned` replaces the last figure typed for a year ahead. The years up to now stay as they are. `extra` is more
    put into savings each year, against the loan, on top of whatever's typed."""
    was = project(rows, first, last)
    out = []
    for r in rows:
        if change := changes.get(r.id):
            typed = {y: was[r.id][n] for n, y in enumerate(range(first, last + 1)) if y <= this_year} | r.typed
            if "planned" in change:
                typed[max(typed)] = change["planned"]
            rule = {k: v for k, v in change.items() if k != "planned"}
            r = replace(r, typed=typed, **rule)  # type: ignore[arg-type]
        out.append(r)
    if extra:
        out.append(Row(0, "Extra", "bank", yearly=extra, offsets=OFFSETTING, typed={this_year: 0}))
    return out


def offset(
    rows: list[Row],
    first: int,
    last: int,
    this_year: int,
    *,
    extra: int = 0,
    rate_bp: int | None = None,
    yearly: int | None = None,
) -> list[dict[str, Any]]:
    """The home loan against the money offsetting it, a year at a time, and the interest that saves.

    A year's interest is on the part of the loan that wasn't covered at the end of the year before; what's `saved` is
    the interest the covered part would have cost. Both are at the loan's rate now, so they're estimates for the past.
    `repaid` is what came off the loan, for the years it's worked out (a typed balance doesn't say why it moved).

    What if, from next year: `extra` more a year against the loan, or another `rate_bp` or `yearly` repayment."""
    years = range(first, last + 1)
    rule = {k: v for k, v in (("rate_bp", rate_bp), ("yearly", yearly)) if v is not None}
    trying = what_if(rows, first, last, this_year, {r.id: rule for r in rows if r.kind == "loan"}, extra)
    rates = {r.id: r.rate_bp for r in rows}
    at = project(trying, first, last)
    loans = [r for r in trying if r.kind == "loan"]
    out: list[dict[str, Any]] = []
    for n, y in enumerate(years):
        against = sum(at[r.id][n] for r in trying if not r.owed and r.offsets)
        owing = sum(at[r.id][n] for r in loans)
        interest = saved = 0.0
        repaid: int | None = 0
        left: float = sum(at[r.id][n - 1] for r in trying if not r.owed and r.offsets) if n else 0
        for r in loans if n else []:
            before = at[r.id][n - 1]
            covered = min(max(left, 0.0), before)
            left -= covered
            if r.over(y):
                continue
            at_rate = (r.rate_bp if y > this_year else rates[r.id]) / 10000
            charged = (before - covered) * at_rate
            interest += charged
            saved += covered * at_rate
            if (y in r.typed and before) or repaid is None:
                repaid = None
            else:
                repaid += at[r.id][n - 1] - at[r.id][n] if before else 0
        out.append(
            {
                "year": y,
                "when": "past" if y < this_year else "now" if y == this_year else "ahead",
                "loan": owing,
                "against": against,
                "effective": owing - against,
                "interest": round(interest) if n else None,
                "saved": round(saved) if n else None,
                "repaid": repaid if n else None,
            }
        )
    return out


def covered_in(years: list[dict[str, Any]], this_year: int) -> int | None:
    """The first year, from now, that ends with the loan covered (or gone)."""
    return next((y["year"] for y in years if y["year"] >= this_year and y["effective"] <= 0), None)


# How a balance is really moving. Only money that's put away or paid off has a pace: a house, super and investments move
# with their markets, so a few weeks of them says nothing about the years ahead, and they keep the sheet's growth.
PACED = ("bank", *DEBTS)
PACE_OVER = 183  # days, back from the latest
PACE_UPDATES = 3
PACE_DAYS = 28


def pace(points: dict[dt.date, int]) -> float | None:
    """Cents a day, from the balances of the last six months; None until there are enough of them, far enough apart."""
    if not points:
        return None
    end = max(points)
    recent = [d for d in points if (end - d).days <= PACE_OVER]
    start = min(recent)
    if len(recent) < PACE_UPDATES or (end - start).days < PACE_DAYS:
        return None
    return (points[end] - points[start]) / (end - start).days


def at_pace(
    rows: list[Row], moves: dict[int, dict[dt.date, int]], first: int, last: int, this_year: int
) -> dict[int, dict[int, int]]:
    """Every row (and net worth, 0) at the end of this year and each after it, if money keeps moving as it has been.
    Savings go on by the same amount. A debt goes on being repaid by what its pace says is being paid, with interest
    worked out as ever. Anything without a pace is the sheet's own. Empty when nothing has one."""
    paces = {
        r.id: p
        for r in rows
        if r.kind in PACED and not r.over(this_year) and (p := pace(moves.get(r.id, {}))) is not None
    }
    if not paces:
        return {}

    def latest(r: Row) -> int:
        points = moves.get(r.id)
        return points[max(points)] if points else r.typed.get(this_year, 0)

    cover = sum(latest(r) for r in rows if r.offsets and not r.owed and not r.over(this_year))
    out = []
    for r in rows:
        if r.id in paces:
            since, a_day = max(moves[r.id]), paces[r.id]
            ends = {
                y: max(round(latest(r) + a_day * (dt.date(y, 12, 31) - since).days), 0)
                for y in range(this_year, (this_year if r.owed else last) + 1)
            }
            typed = {y: v for y, v in r.typed.items() if y < this_year} | ends
            yearly = r.yearly
            if r.owed:
                charged = max(latest(r) - (cover if r.kind == "loan" else 0), 0) * r.rate_bp / 10000
                yearly = round(charged - a_day * 365)
            r = replace(r, typed=typed, yearly=yearly, yearly_from=None)
        out.append(r)
    at = project(out, first, last)
    years: dict[int, dict[int, int]] = {}
    for y in range(this_year, last + 1):
        values = {r.id: at[r.id][y - first] for r in out}
        years[y] = {0: sum(-values[r.id] if r.owed else values[r.id] for r in out)} | values
    return years
