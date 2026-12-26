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


def keep(
    rows: list[Row],
    first: int,
    last: int,
    this_year: int,
    changes: dict[int, dict[str, int]],
    extra: int = 0,
    into: int | None = None,
) -> list[Row]:
    """The rows as they'd be with a what-if kept: the same years `what_if` shows, with the extra put into a bank row
    (`into`) instead of one of its own. Its planned balances go up by what would have been put away by then, and years
    that are worked out have it added to the row's yearly amount."""
    out = what_if(rows, first, last, this_year, changes)
    if not extra:
        return out
    n = next(k for k, r in enumerate(out) if r.id == into)
    row = out[n]
    was = project([row], first, last)[row.id]
    typed = {y: v + extra * max(y - this_year, 0) for y, v in row.typed.items()}
    if any(y not in row.typed for y in range(this_year + 1, last + 1)):
        # What's already added can start later than the extra does; the years before then are written in.
        for y in range(this_year + 1, min(row.yearly_from or 0, last + 1)):
            typed.setdefault(y, was[y - first] + extra * (y - this_year))
        row = replace(row, yearly=row.yearly + extra)
    out[n] = replace(row, typed=typed)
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
    out = paced(rows, moves, last, this_year)
    if out is None:
        return {}
    at = project(out, first, last)
    years: dict[int, dict[int, int]] = {}
    for y in range(this_year, last + 1):
        values = {r.id: at[r.id][y - first] for r in out}
        years[y] = {0: sum(-values[r.id] if r.owed else values[r.id] for r in out)} | values
    return years


def paced(rows: list[Row], moves: dict[int, dict[dt.date, int]], last: int, this_year: int) -> list[Row] | None:
    """The rows with their years ahead at the pace they're moving; None when nothing has one."""
    paces = {
        r.id: p
        for r in rows
        if r.kind in PACED and not r.over(this_year) and (p := pace(moves.get(r.id, {}))) is not None
    }
    if not paces:
        return None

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
    return out


# When we could stop work. Only money that can be spent counts: a home and other things are kept, not lived on.
SUPER_OPENS = 60


@dataclass(frozen=True)
class Stop:
    """What stopping work is worked out from. Rates are basis points."""

    born: int
    spend: int  # a year, in today's money
    until: int = 90  # the age the money has to last to
    growth_bp: int = 500  # a year on everything, once stopped or past the sheet's last year
    inflation_bp: int = 250


def stopping(
    rows: list[Row], first: int, last: int, this_year: int, plan: Stop, year: int | None = None
) -> dict[str, Any]:
    """The most that could be spent a year (today's money) by the year work stops, the first year that covers the
    plan's spending, and the money year by year if it stopped at the end of `year` (or that first year).

    Up to the sheet's last year everything's the sheet's own. After it nothing owned grows faster than the plan's
    growth, so a high rate doesn't run on for decades, and a bank balance planned year by year goes on rising by what it
    has on average. On stopping, what's owed is cleared out of the savings; a
    year's spending comes out at its start, from savings first and from super once it opens."""
    end = plan.born + plan.until
    near = project(rows, first, last)

    def carried(r: Row) -> Row:
        now, then = near[r.id][this_year - first], near[r.id][-1]
        yearly = r.yearly
        if r.kind == "bank" and not yearly and any(y > this_year for y in r.typed):
            yearly = max(round((then - now) / (last - this_year)), 0)
        rate = r.rate_bp if r.owed else min(r.rate_bp, plan.growth_bp)
        return replace(r, typed={last: then}, rate_bp=rate, yearly=yearly)

    later = [carried(r) for r in rows]
    far = project(later, last, max(end, last))
    grow, rise = 1 + plan.growth_bp / 10000, 1 + plan.inflation_bp / 10000

    def at(y: int) -> tuple[float, float, float]:
        """Savings, super and debts at the end of a year."""
        figures, start = (near, first) if y <= last else (far, last)
        totals = {True: 0.0, False: 0.0}
        super_ = 0.0
        for r in rows:
            v = figures[r.id][y - start]
            if r.kind == "super":
                super_ += v
            elif r.owed or r.kind in LIQUID:
                totals[r.owed] += v
        return totals[False], super_, totals[True]

    def most(y: int) -> int:
        """The spending a year that would run everything down to nothing at the end, or the savings by the time super
        opens if that's less."""
        savings, super_, debts = at(y)
        left = savings - debts
        before = every = 0.0
        for k in range(y + 1, end + 1):
            cost = rise ** (k - this_year) / grow ** (k - y - 1)
            every += cost
            if k - plan.born < SUPER_OPENS:
                before += cost
        can = (left + super_) / every
        if before:
            can = min(can, left / before)
        return max(int(can), 0)

    options = [{"year": y, "age": y - plan.born, "spend": most(y)} for y in range(this_year, end)]
    earliest = next((o["year"] for o in options if o["spend"] >= plan.spend), None)
    chosen = year if year is not None else earliest
    out: list[dict[str, Any]] = []
    runs_out = None
    savings = super_ = 0.0
    for y in range(this_year, end + 1) if chosen is not None else ():
        debts, drawn, short = 0.0, 0.0, 0.0
        if y <= (chosen or 0):
            savings, super_, debts = at(y)
            shown = (savings, super_)
            if y == chosen:
                # Super can clear what's owed only once it's open.
                savings -= debts
                if savings < 0 and y - plan.born >= SUPER_OPENS:
                    super_, savings = super_ + savings, 0.0
        else:
            need = plan.spend * rise ** (y - this_year)
            if y - plan.born >= SUPER_OPENS:
                savings, super_ = savings + min(super_, 0.0), max(super_, 0.0)
                from_super = min(max(need - max(savings, 0.0), 0.0), super_)
            else:
                from_super = 0.0
            from_savings = min(need - from_super, max(savings, 0.0))
            drawn = from_savings + from_super
            short = need - drawn
            # A few cents of rounding isn't running out.
            if short > 100 and runs_out is None:
                runs_out = y
            savings = (savings - from_savings) * grow if savings > 0 else savings
            super_ = (super_ - from_super) * grow
            shown = (max(savings, 0.0), max(super_, 0.0))
        today = rise ** (y - this_year)
        out.append(
            {
                "year": y,
                "age": y - plan.born,
                "savings": round(shown[0] / today),
                "super": round(shown[1] / today),
                "debts": round(debts / today),
                "drawn": round(drawn / today),
                "short": round(short / today) if short > 100 else 0,
            }
        )
    return {"options": options, "earliest": earliest, "year": chosen, "years": out, "runs_out": runs_out}
