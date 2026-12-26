"""
The balance sheet: one column a year, one row for each thing owned or owed, kept the way a yearly spreadsheet is.

It holds only what's typed (a figure for a row and a year) and each row's rule for the years after (growth, what's
added). Everything else is worked out by app.features.sheet.model. Its figures are its own: it can be started from
the rest of the app's balances, but doesn't change them, and later check-ins don't change it.
"""

from __future__ import annotations

import datetime as dt
import json
import sqlite3
import time
from typing import Any

from app.core import dates
from app.core.database import Database
from app.features.accounts.service import AccountsService
from app.features.investments.service import InvestmentsService
from app.features.networth.service import NetWorthService
from app.features.retirement.service import RetirementService
from app.features.sheet.model import (
    DEBTS,
    KINDS,
    NOT_OFFSETTING,
    OFFSET_ACCOUNT,
    OFFSETTING,
    PACED,
    Row,
    Stop,
    at_pace,
    columns,
    covered_in,
    keep,
    offset,
    pace,
    paced,
    project,
    stopping,
    unchanged,
    what_if,
)

KEY = "sheet:settings"
UNDO = "sheet:undo"  # what the last kept what-if replaced
EXTRA = "Extra savings"
# The plan for stopping work: usual, least, most, and what's said otherwise.
STOP_LIMITS = {
    "until": (90, 65, 110, "The age the money lasts to should be between 65 and 110."),
    "growth_bp": (500, 0, 1500, "The growth should be between 0 and 15%."),
    "inflation_bp": (250, 0, 1000, "Rising prices should be between 0 and 10%."),
}
AHEAD = 10
MAX_ROWS = 40
NET_WORTH = 0  # the row a net worth goal is kept under
LOOK_AHEAD = 30  # years past the sheet's last to look for the loan being covered
MAX_AMOUNT = 10**13  # $100 billion, in cents


def _whole(value: Any, lo: int, hi: int, problem: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not lo <= value <= hi:
        raise ValueError(problem)
    return value


def _year(value: Any, lo: int, hi: int) -> int:
    try:
        year = int(value)
    except (TypeError, ValueError):
        raise ValueError("That isn't a year.") from None
    return _whole(year, lo, hi, f"Choose a year between {lo} and {hi}.")


class SheetService:
    def __init__(
        self,
        db: Database,
        accounts: AccountsService,
        investments: InvestmentsService,
        retirement: RetirementService,
        networth: NetWorthService,
    ):
        self.db = db
        self.accounts = accounts
        self.investments = investments
        self.retirement = retirement
        self.networth = networth

    # -- reading -------------------------------------------------------------------------------

    @staticmethod
    def _rows(conn: sqlite3.Connection) -> list[Row]:
        rows = [
            Row(*r)
            for r in conn.execute(
                "SELECT id, name, kind, rate_bp, yearly, yearly_from, offsets, ended FROM sheet_rows"
                " WHERE removed_at IS NULL ORDER BY sort, id"
            )
        ]
        by_id = {r.id: r for r in rows}
        for row_id, year, amount in conn.execute("SELECT row_id, year, amount FROM sheet_values"):
            if row_id in by_id:
                by_id[row_id].typed[year] = amount
        return rows

    @staticmethod
    def _settings(conn: sqlite3.Connection) -> dict[str, Any]:
        row = conn.execute("SELECT value FROM kv WHERE key = ?", (KEY,)).fetchone()
        saved: dict[str, Any] = json.loads(row[0]) if row else {}
        return saved

    def sheet(self) -> dict[str, Any]:
        """Every row and every year's column, and what's been removed. With no rows yet, `rows` and `years` are empty,
        and `can_start` says whether the rest of the app has balances to start from."""
        this_year = dates.today().year
        with self.db.reading() as conn:
            rows = self._rows(conn)
            settings = self._settings(conn)
            goals: dict[str, dict[str, int]] = {}
            for row_id, year, amount in conn.execute(
                "SELECT row_id, year, amount FROM sheet_goals ORDER BY row_id, year"
            ):
                if row_id == NET_WORTH or any(r.id == row_id for r in rows):
                    goals.setdefault(str(row_id), {})[str(year)] = amount
            moves = self._moves(conn)
            checked = [r[0] for r in conn.execute("SELECT year FROM sheet_checked ORDER BY year")]
            removed = [
                {"id": r[0], "name": r[1], "kind": r[2]}
                for r in conn.execute(
                    "SELECT id, name, kind FROM sheet_rows WHERE removed_at IS NOT NULL ORDER BY removed_at DESC, id"
                )
            ]
        if not rows:
            can_start = bool(self._from_app())
            return {
                "this_year": this_year,
                "rows": [],
                "years": [],
                "goals": {},
                "checked": [],
                "pace": {"years": {}, "items": {}},
                "removed": removed,
                "can_start": can_start,
            }
        first, last = self._span(rows, settings, this_year)
        return {
            "this_year": this_year,
            "rows": [
                {
                    "id": r.id,
                    "name": r.name,
                    "kind": r.kind,
                    "owed": r.owed,
                    "rate_bp": r.rate_bp,
                    "yearly": r.yearly,
                    "yearly_from": r.yearly_from,
                    "offsets": r.offsets,
                    "ended": r.ended,
                }
                for r in rows
            ],
            "years": columns(rows, first, last, this_year, settings.get("born")),
            "goals": goals,
            "checked": checked,
            "pace": {
                "years": at_pace(rows, moves, first, last, this_year),
                "items": {r.id: self._item_pace(moves.get(r.id, {})) for r in rows if r.kind in PACED},
            },
            "removed": removed,
        }

    @staticmethod
    def _moves(conn: sqlite3.Connection) -> dict[int, dict[dt.date, int]]:
        moves: dict[int, dict[dt.date, int]] = {}
        for row_id, day, amount in conn.execute("SELECT row_id, date, amount FROM sheet_moves ORDER BY row_id, date"):
            moves.setdefault(row_id, {})[dt.date.fromisoformat(day)] = amount
        return moves

    @staticmethod
    def _item_pace(points: dict[dt.date, int]) -> dict[str, Any]:
        """An item's balances by day, and how much it moves a fortnight (null until there's enough to tell)."""
        a_day = pace(points)
        return {
            "fortnight": None if a_day is None else round(a_day * 14),
            "points": [{"date": d.isoformat(), "amount": v} for d, v in sorted(points.items())],
        }

    @staticmethod
    def _span(rows: list[Row], settings: dict[str, Any], this_year: int) -> tuple[int, int]:
        first = min([this_year, *(y for r in rows for y in r.typed)])
        return first, max(this_year + 1, settings.get("last_year") or this_year + AHEAD)

    def offset(self, extra: int = 0, rate_bp: int | None = None, yearly: int | None = None) -> dict[str, Any]:
        """The home loan against what offsets it, or a what-if of it (nothing's saved). `covered` is the year they
        meet, which can be after the sheet's last. `loan` is null with no home loan, or more than one to change."""
        _whole(extra, 0, MAX_AMOUNT, "The extra a year should be an amount.")
        if rate_bp is not None:
            _whole(rate_bp, 0, 10000, "The rate should be between 0 and 100%.")
        if yearly is not None:
            _whole(yearly, 0, MAX_AMOUNT, "The repayments a year should be an amount.")
        this_year = dates.today().year
        with self.db.reading() as conn:
            rows = self._rows(conn)
            first, last = self._span(rows, self._settings(conn), this_year)
        loans = [r for r in rows if r.kind == "loan" and not r.over(this_year)]
        years = offset(rows, first, last + LOOK_AHEAD, this_year, extra=extra, rate_bp=rate_bp, yearly=yearly)
        shown = [y for y in years if y["year"] <= last]
        one = loans[0] if len(loans) == 1 else None
        return {
            "this_year": this_year,
            "years": shown if loans else [],
            "covered": covered_in(years, this_year) if loans else None,
            "against": [r.name for r in rows if not r.owed and r.offsets and not r.over(this_year)],
            "loan": {"name": one.name, "rate_bp": one.rate_bp, "yearly": one.yearly} if one else None,
        }

    def try_out(self, body: dict[str, Any]) -> dict[str, Any]:
        """The sheet's years with something changed from next year, saving nothing: {"extra": 500000, "rows": [{"id": 3,
        "rate_bp": 700, "yearly": 100000, "planned": 90000000}]}. `planned` is an item's last figure for a year ahead."""
        extra = _whole(body.get("extra", 0), 0, MAX_AMOUNT, "The extra a year should be an amount.")
        this_year = dates.today().year
        with self.db.reading() as conn:
            rows = self._rows(conn)
            settings = self._settings(conn)
        if not rows:
            return {"years": [], "covered": None}
        changes = self._changes(rows, body, this_year)
        first, last = self._span(rows, settings, this_year)
        end = last + LOOK_AHEAD
        rows = what_if(rows, first, end, this_year, changes, extra)
        years = columns(rows, first, end, this_year, settings.get("born"))
        loan = any(r.kind == "loan" and not r.over(this_year) for r in rows)
        met = (y["year"] for y in years if y["year"] >= this_year and (y["effective_mortgage"] or 0) <= 0)
        return {"years": [y for y in years if y["year"] <= last], "covered": next(met, None) if loan else None}

    def _changes(self, rows: list[Row], body: dict[str, Any], this_year: int) -> dict[int, dict[str, int]]:
        """A what-if's changed rows, as the model takes them."""
        raw = body.get("rows") or []
        if not isinstance(raw, list):
            raise ValueError("The rows should be a list.")
        by_id = {r.id: r for r in rows}
        changes: dict[int, dict[str, int]] = {}
        for item in raw:
            row = by_id.get(item["id"]) if isinstance(item, dict) and isinstance(item.get("id"), int) else None
            if row is None:
                raise LookupError("That item isn't on the sheet any more.")
            rate, yearly, _ = self._rule({"rate_bp": row.rate_bp, "yearly": row.yearly, **item}, row.name)
            changes[row.id] = {"rate_bp": rate, "yearly": yearly}
            if "planned" in item:
                if not any(y > this_year for y in row.typed):
                    raise ValueError(f"{row.name} has no figure typed for a year ahead.")
                changes[row.id]["planned"] = self._amount(item["planned"], row.name)
        return changes

    def keep(self, body: dict[str, Any]) -> dict[str, Any]:
        """Keep a what-if (as in `try_out`): {"as": "sheet"} puts its changes on the sheet, and {"as": "goals"} makes
        where it lands the goals for net worth and everything it moves, for every year ahead. The extra goes into the
        bank item `into`; null puts it in one of its own. Either can be undone. With "look" nothing's saved: it answers
        with what the goals would be for, and how many are there already."""
        how = body.get("as")
        if how not in ("sheet", "goals"):
            raise ValueError("Keep it on the sheet or as goals.")
        look = bool(body.get("look"))
        if look and how == "sheet":
            raise ValueError("Try it out to see it on the sheet.")
        extra = _whole(body.get("extra", 0), 0, MAX_AMOUNT, "The extra a year should be an amount.")
        this_year = dates.today().year
        with self.db.writing() as conn:
            rows = self._rows(conn)
            changes = self._changes(rows, body, this_year)
            if not rows or not (changes or extra):
                raise ValueError("There's nothing changed to keep.")
            first, last = self._span(rows, self._settings(conn), this_year)
            into = body.get("into")
            was = rows
            if extra and into is None:
                # An item of its own, for a sheet with no bank account that would do.
                was = [*rows, Row(0, EXTRA, "bank", offsets=OFFSETTING, typed={this_year: 0})]
                into = 0
            elif extra and not any(r.id == into and r.kind == "bank" and not r.ended for r in rows):
                raise LookupError("That account isn't on the sheet any more.")
            kept = keep(was, first, last, this_year, changes, extra, into)
            if how == "goals":
                looked = self._keep_goals(conn, was, kept, first, last, this_year, look)
                if look:
                    return looked
            else:
                self._keep_rows(conn, rows, kept, this_year)
        return self.sheet()

    def _keep_rows(self, conn: sqlite3.Connection, rows: list[Row], kept: list[Row], this_year: int) -> None:
        undo: dict[str, Any] = {"rows": [], "values": []}
        before = {r.id: r for r in rows}
        for r in kept:
            old = before.get(r.id)
            if old is None:
                self._fresh_name(rows, EXTRA)
                if len(rows) >= MAX_ROWS:
                    raise ValueError(f"A sheet can have up to {MAX_ROWS} items.")
                self._insert(
                    conn, r.name, r.kind, r.rate_bp, r.yearly, r.yearly_from, r.offsets, dict(sorted(r.typed.items()))
                )
                undo["added"] = conn.execute("SELECT MAX(id) FROM sheet_rows").fetchone()[0]
                continue
            if (r.rate_bp, r.yearly) != (old.rate_bp, old.yearly):
                undo["rows"].append([old.rate_bp, old.yearly, r.id])
                conn.execute("UPDATE sheet_rows SET rate_bp = ?, yearly = ? WHERE id = ?", (r.rate_bp, r.yearly, r.id))
            started = min(old.typed, default=this_year)
            for y, v in r.typed.items():
                if y < started or old.typed.get(y) == v:
                    continue
                undo["values"].append([r.id, y, old.typed.get(y)])
                conn.execute(
                    "INSERT OR REPLACE INTO sheet_values (row_id, year, amount) VALUES (?, ?, ?)", (r.id, y, v)
                )
        self._save_undo(conn, undo)

    def _keep_goals(
        self,
        conn: sqlite3.Connection,
        was: list[Row],
        kept: list[Row],
        first: int,
        last: int,
        this_year: int,
        look: bool,
    ) -> dict[str, Any]:
        """Goals from a kept what-if, to the dollar: net worth's, and each item's that it moves."""
        before, after = project(was, first, last), project(kept, first, last)
        ahead = range(this_year + 1, last + 1)
        moved = [r for r in kept if r.id and not r.over(last) and before[r.id] != after[r.id]]
        net = {y: sum((-1 if r.owed else 1) * after[r.id][y - first] for r in kept) for y in ahead}
        goals = [(NET_WORTH, y, v) for y, v in net.items()]
        goals += [(r.id, y, after[r.id][y - first]) for r in moved for y in ahead]
        there = {
            (r, y): v
            for r, y, v in conn.execute("SELECT row_id, year, amount FROM sheet_goals")
            if any((r, y) == (g[0], g[1]) for g in goals)
        }
        if look:
            return {"items": [r.name for r in moved], "first": this_year + 1, "last": last, "replaces": len(there)}
        conn.executemany(
            "INSERT OR REPLACE INTO sheet_goals (row_id, year, amount) VALUES (?, ?, ?)",
            [(i, y, round(v / 100) * 100) for i, y, v in goals],
        )
        self._save_undo(conn, {"goals": [[i, y, there.get((i, y))] for i, y, _ in goals]})
        return {}

    @staticmethod
    def _save_undo(conn: sqlite3.Connection, undo: dict[str, Any]) -> None:
        conn.execute("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)", (UNDO, json.dumps(undo)))

    def undo_keep(self) -> dict[str, Any]:
        """Put back what the last kept what-if changed, and only that."""
        with self.db.writing() as conn:
            saved = conn.execute("SELECT value FROM kv WHERE key = ?", (UNDO,)).fetchone()
            if saved is None:
                raise LookupError("There's nothing to undo.")
            undo = json.loads(saved[0])
            conn.executemany("UPDATE sheet_rows SET rate_bp = ?, yearly = ? WHERE id = ?", undo.get("rows", []))
            for table, key in (("sheet_values", "values"), ("sheet_goals", "goals")):
                for row_id, year, amount in undo.get(key, []):
                    if amount is None:
                        conn.execute(f"DELETE FROM {table} WHERE row_id = ? AND year = ?", (row_id, year))
                    else:
                        conn.execute(
                            f"INSERT OR REPLACE INTO {table} (row_id, year, amount) VALUES (?, ?, ?)",
                            (row_id, year, amount),
                        )
            if added := undo.get("added"):
                for table, key in (("sheet_values", "row_id"), ("sheet_moves", "row_id"), ("sheet_goals", "row_id")):
                    conn.execute(f"DELETE FROM {table} WHERE {key} = ?", (added,))
                conn.execute("DELETE FROM sheet_rows WHERE id = ?", (added,))
            conn.execute("DELETE FROM kv WHERE key = ?", (UNDO,))
        return self.sheet()

    def stop(self, year: int | None = None, **tried: int | None) -> dict[str, Any]:
        """When we could stop work, from the sheet, with the saved plan or a what-if of it (nothing's saved). `needs` is
        what's missing to work it out: "sheet", "born" or "spend". `at_pace` is the first year at the pace money's
        really moving, null until there is one; false when it never gets there."""
        this_year = dates.today().year
        with self.db.reading() as conn:
            rows = self._rows(conn)
            settings = self._settings(conn)
            moves = self._moves(conn)
        rows = [r for r in rows if not r.over(this_year)]
        born = settings.get("born")
        saved = settings.get("stop") or {}
        plan = self._stop_plan(saved | {k: v for k, v in tried.items() if v is not None})
        needs = [k for k, ok in (("sheet", rows), ("born", born), ("spend", plan.get("spend"))) if not ok]
        base = {"needs": needs, "born": born, "plan": plan, "saved": bool(saved), "this_year": this_year}
        if needs or not born:
            return base
        stop = Stop(born=int(born), **plan)
        if born + stop.until <= this_year:
            raise ValueError("The money has to last to an age still ahead.")
        if year is not None:
            _year(year, this_year, born + stop.until - 1)
        first, last = self._span(rows, settings, this_year)
        going = paced(rows, moves, last, this_year)
        at_pace = None if going is None else stopping(going, first, last, this_year, stop)["earliest"] or False
        return base | stopping(rows, first, last, this_year, stop, year) | {"at_pace": at_pace, "sheet_to": last}

    def save_stop(self, body: dict[str, Any]) -> dict[str, Any]:
        """Keep the plan for stopping work: {"spend": 7000000, "until": 90, "growth_bp": 500, "inflation_bp": 250,
        "born": 1990}, or only what's changed."""
        with self.db.writing() as conn:
            settings = self._checked_settings({"born": body.get("born")}, self._settings(conn))
            changed = {k: body[k] for k in ("spend", *STOP_LIMITS) if body.get(k) is not None}
            settings["stop"] = self._stop_plan((settings.get("stop") or {}) | changed)
            self._save_settings(conn, settings)
        return self.stop()

    @staticmethod
    def _stop_plan(raw: dict[str, Any]) -> dict[str, int]:
        plan = {k: _whole(raw.get(k, usual), lo, hi, said) for k, (usual, lo, hi, said) in STOP_LIMITS.items()}
        if raw.get("spend") is not None:
            plan["spend"] = _whole(raw["spend"], 1, MAX_AMOUNT, "What you'd spend a year should be an amount.")
        return plan

    # -- starting one --------------------------------------------------------------------------

    def start(self) -> dict[str, Any]:
        """A sheet from the rest of the app's balances today, as this year's column."""
        rows = self._from_app()
        if not rows:
            raise ValueError("There are no balances in the app to start from.")
        people = self.retirement.people()
        return self.load({"rows": rows, "born": people[0]["born"] if people else None})

    def _from_app(self) -> list[dict[str, Any]]:
        year = str(dates.today().year)
        overview = self.accounts.overview()
        people = self.retirement.people()
        settings = self.retirement.settings()
        funds = self.investments.overview()["funds"]
        rows: list[dict[str, Any]] = []

        def add(name: str, kind: str, amount: int, **rule: Any) -> None:
            rows.append({"name": name, "kind": kind, "values": {year: amount}, **rule})

        for a in overview["accounts"]:
            offsets = OFFSETTING if a["offsets_loan"] else NOT_OFFSETTING
            add(a["name"], "bank", a["balance"], offsets=offsets)
        if people:
            added = sum(
                round((p["salary"] * p["rate"] + p["sacrifice"]) * (1 - settings["contrib_tax"])) for p in people
            )
            rate = round((settings["super_return"] - (settings["super_fee"] or 0)) * 10000)
            add("Super", "super", sum(p["balance"] for p in people), rate_bp=rate, yearly=added)
        for thing in self.networth.assets():
            add(thing["name"], "home" if thing["group"] == "home" else "other", thing["value"])
        for name, kind, crypto in (("Crypto", "crypto", True), ("Shares", "shares", False)):
            value = sum(f["value"] for f in funds if (f.get("kind") == "crypto") == crypto)
            if value:
                add(name, kind, value)
        loan = overview["loan"]
        if loan:
            repaid = (loan["repayment"] or 0) * 12
            add(loan["name"], "loan", loan["balance"], rate_bp=loan["rate_bp"] or 0, yearly=repaid)
        for thing in self.networth.assets():
            owed = thing["owed"]
            if owed["amount"]:
                name = owed["name"] or f"Owed on {thing['name']}"
                add(name, "debt", owed["amount"], rate_bp=owed["rate_bp"] or 0)
        return rows

    def load(self, body: dict[str, Any]) -> dict[str, Any]:
        """A whole sheet at once: {"born": 1990, "last_year": 2036, "rows": [{"name", "kind", "rate_bp", "yearly",
        "yearly_from", "offsets", "values": {"2025": cents}}]}. Only when there isn't one, so it can't replace one."""
        this_year = dates.today().year
        raw = body.get("rows")
        if not isinstance(raw, list) or not raw or len(raw) > MAX_ROWS:
            raise ValueError(f"A sheet needs between 1 and {MAX_ROWS} rows.")
        rows = []
        for item in raw:
            name = self._name(item)
            kind = self._kind(item, name)
            values = item.get("values") or {}
            if not isinstance(values, dict):
                raise ValueError(f"{name}: its figures should be given by year.")
            typed = {_year(y, this_year - 60, this_year + 60): self._amount(v, name) for y, v in values.items()}
            rows.append((name, kind, *self._rule(item, name), self._offsets(item, name), typed))
        settings = self._checked_settings(body, {})
        with self.db.writing() as conn:
            if conn.execute("SELECT 1 FROM sheet_rows WHERE removed_at IS NULL LIMIT 1").fetchone():
                raise ValueError("There's already a balance sheet, so nothing was loaded.")
            for row in rows:
                self._insert(conn, *row)
            self._check(conn, *(y for row in rows for y in row[-1] if y <= this_year))
            self._keep(conn)
            self._save_settings(conn, settings)
        return self.sheet()

    @staticmethod
    def _check(conn: sqlite3.Connection, *years: int) -> None:
        conn.executemany("INSERT OR IGNORE INTO sheet_checked (year) VALUES (?)", [(y,) for y in years])

    def _keep(self, conn: sqlite3.Connection) -> None:
        """Keep today's balances: every typed figure for this year, moved or not, since standing still counts too."""
        today = dates.today()
        conn.executemany(
            "INSERT OR REPLACE INTO sheet_moves (row_id, date, amount) VALUES (?, ?, ?)",
            [
                (r.id, today.isoformat(), r.typed[today.year])
                for r in self._rows(conn)
                if today.year in r.typed and not r.over(today.year)
            ],
        )

    @staticmethod
    def _insert(conn: sqlite3.Connection, *row: Any) -> None:
        *fields, typed = row
        row_id = conn.execute(
            "INSERT INTO sheet_rows (name, kind, rate_bp, yearly, yearly_from, offsets, sort)"
            " VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM sheet_rows))",
            fields,
        ).lastrowid
        conn.executemany(
            "INSERT INTO sheet_values (row_id, year, amount) VALUES (?, ?, ?)",
            [(row_id, y, v) for y, v in typed.items()],
        )

    # -- what's on it --------------------------------------------------------------------------

    @staticmethod
    def _name(item: Any) -> str:
        name = " ".join(str(item.get("name") or "").split())[:40] if isinstance(item, dict) else ""
        if not name:
            raise ValueError("Give it a name.")
        return name

    @staticmethod
    def _kind(item: dict[str, Any], name: str) -> str:
        kind = item.get("kind")
        if kind not in KINDS:
            raise ValueError(f"{name}: its kind should be one of {', '.join(KINDS)}.")
        return str(kind)

    @staticmethod
    def _offsets(item: dict[str, Any], name: str) -> int:
        offsets = _whole(item.get("offsets", 0), 0, OFFSET_ACCOUNT, f"{name}: offsets should be 0, 1 or 2.")
        # Only money in the bank sits against the loan.
        return offsets if item.get("kind") == "bank" else NOT_OFFSETTING

    def add_row(self, body: dict[str, Any]) -> dict[str, Any]:
        """Something new on the sheet, with what it is this year: {"name": "Car", "kind": "other", "amount": 2700000},
        and its rule as in `load`. It's nothing in the years before, until they're typed."""
        name = self._name(body)
        row = (name, self._kind(body, name), *self._rule(body, name), self._offsets(body, name))
        typed = {dates.today().year: self._amount(body.get("amount", 0), name)}
        with self.db.writing() as conn:
            rows = self._rows(conn)
            if len(rows) >= MAX_ROWS:
                raise ValueError(f"A sheet can have up to {MAX_ROWS} items.")
            self._fresh_name(rows, name)
            self._insert(conn, *row, typed)
            if not rows:
                self._check(conn, *typed)
            conn.execute(
                "INSERT OR REPLACE INTO sheet_moves (row_id, date, amount)"
                " SELECT id, ?, ? FROM sheet_rows WHERE removed_at IS NULL AND name = ?",
                (dates.today().isoformat(), typed[dates.today().year], name),
            )
        return self.sheet()

    @staticmethod
    def _fresh_name(rows: list[Row], name: str, but: int | None = None) -> None:
        if any(r.name.lower() == name.lower() and r.id != but for r in rows):
            raise ValueError(f"There's already an item called {name}.")

    def save_row(self, row_id: int, body: dict[str, Any]) -> dict[str, Any]:
        """Change an item: its name, kind (an asset stays one), rule or offsets. {"ended": 2026} finishes it from that
        year with its past kept, and null undoes that. {"removed": true} takes it off every year; false puts it back."""
        this_year = dates.today().year
        with self.db.writing() as conn:
            rows = self._rows(conn)
            row = next((r for r in rows if r.id == row_id), None)
            if "removed" in body:
                if not conn.execute("SELECT 1 FROM sheet_rows WHERE id = ?", (row_id,)).fetchone():
                    raise LookupError("That item isn't on the sheet any more.")
                if not body["removed"] and row is None and len(rows) >= MAX_ROWS:
                    raise ValueError(f"A sheet can have up to {MAX_ROWS} items.")
                when = int(time.time()) if body["removed"] else None
                conn.execute("UPDATE sheet_rows SET removed_at = ? WHERE id = ?", (when, row_id))
            elif row is None:
                raise LookupError("That item isn't on the sheet any more.")
            else:
                now = {k: getattr(row, k) for k in ("name", "kind", "rate_bp", "yearly", "yearly_from", "offsets")}
                item = {**now, **body}
                name = self._name(item)
                kind = self._kind(item, name)
                if (kind in DEBTS) != row.owed:
                    raise ValueError(f"{name}: something owned can't become a debt, or the other way. Add a new item.")
                self._fresh_name(rows, name, row_id)
                ended = body.get("ended", row.ended)
                if ended is not None:
                    ended = _year(ended, this_year - 60, this_year + 60)
                conn.execute(
                    "UPDATE sheet_rows SET name = ?, kind = ?, rate_bp = ?, yearly = ?, yearly_from = ?, offsets = ?,"
                    " ended = ? WHERE id = ?",
                    (name, kind, *self._rule(item, name), self._offsets(item, name), ended, row_id),
                )
        return self.sheet()

    # -- changing it ---------------------------------------------------------------------------

    @staticmethod
    def _amount(value: Any, name: str) -> int:
        return _whole(value, -MAX_AMOUNT, MAX_AMOUNT, f"{name}: that figure isn't an amount.")

    @staticmethod
    def _rule(item: dict[str, Any], name: str) -> tuple[int, int, int | None]:
        rate = _whole(item.get("rate_bp", 0), -5000, 10000, f"{name}: the yearly rate should be between −50% and 100%.")
        yearly = _whole(item.get("yearly", 0), -MAX_AMOUNT, MAX_AMOUNT, f"{name}: that yearly amount isn't an amount.")
        since = item.get("yearly_from")
        return rate, yearly, None if since is None else _year(since, 1900, 2200)

    @staticmethod
    def _checked_settings(body: dict[str, Any], was: dict[str, Any]) -> dict[str, Any]:
        this_year = dates.today().year
        out = dict(was)
        if body.get("born") is not None:
            out["born"] = _year(body["born"], this_year - 119, this_year)
        if body.get("last_year") is not None:
            out["last_year"] = _year(body["last_year"], this_year + 1, this_year + 50)
        return out

    @staticmethod
    def _save_settings(conn: sqlite3.Connection, settings: dict[str, Any]) -> None:
        conn.execute("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)", (KEY, json.dumps(settings)))

    def save_year(self, year: int, body: dict[str, Any]) -> dict[str, Any]:
        """Type a year's figures: {"values": {"3": 8000000, "4": null}}. Rows left out keep theirs; null takes a typed
        figure off a year ahead, so it's worked out again."""
        this_year = dates.today().year
        _year(year, this_year - 60, this_year + 60)
        values = body.get("values")
        if not isinstance(values, dict) or not values:
            raise ValueError("There are no figures to save.")
        with self.db.writing() as conn:
            rows = {str(r.id): r for r in self._rows(conn)}
            for key, value in values.items():
                row = rows.get(str(key))
                if row is None:
                    raise LookupError("That row isn't on the sheet any more.")
                if value is None:
                    if year <= this_year:
                        raise ValueError(f"{row.name}: type a figure for {year}, or 0.")
                    conn.execute("DELETE FROM sheet_values WHERE row_id = ? AND year = ?", (row.id, year))
                else:
                    conn.execute(
                        "INSERT OR REPLACE INTO sheet_values (row_id, year, amount) VALUES (?, ?, ?)",
                        (row.id, year, self._amount(value, row.name)),
                    )
            if year <= this_year:
                self._check(conn, year)
            if year == this_year:
                self._keep(conn)
        return self.sheet()

    def save_move(self, body: dict[str, Any]) -> dict[str, Any]:
        """What an item was on a day already gone, to see its pace sooner: {"id": 3, "date": "2026-11-28", "amount":
        8000000}. A null amount forgets that day. The sheet's own figures don't change."""
        today = dates.today()
        try:
            day = dt.date.fromisoformat(str(body.get("date")))
        except ValueError:
            raise ValueError("That isn't a date.") from None
        with self.db.writing() as conn:
            row = next((r for r in self._rows(conn) if r.id == body.get("id")), None)
            if row is None:
                raise LookupError("That item isn't on the sheet any more.")
            if body.get("amount") is None:
                conn.execute("DELETE FROM sheet_moves WHERE row_id = ? AND date = ?", (row.id, day.isoformat()))
            else:
                if not today - dt.timedelta(days=730) <= day < today:
                    raise ValueError("Choose a day before today, in the last two years.")
                conn.execute(
                    "INSERT OR REPLACE INTO sheet_moves (row_id, date, amount) VALUES (?, ?, ?)",
                    (row.id, day.isoformat(), self._amount(body["amount"], row.name)),
                )
        return self.sheet()

    def guide(self, body: dict[str, Any]) -> dict[str, Any]:
        """Where something would be each year if nothing changes, to set goals against (nothing's saved): {"id": 3,
        "goals": {"2027": 8000000}}, with the goals as they're being typed. An id of 0 is net worth, which is the
        sheet's own."""
        this_year = dates.today().year
        raw = body.get("goals") or {}
        if not isinstance(raw, dict):
            raise ValueError("The goals should be given by year.")
        with self.db.reading() as conn:
            rows = self._rows(conn)
            first, last = self._span(rows, self._settings(conn), this_year)
        row_id = body.get("id")
        if row_id == NET_WORTH and rows:
            years = columns(rows, first, last, this_year, None)
            return {"years": {str(y["year"]): y["net"] for y in years if y["year"] >= this_year}}
        row = next((r for r in rows if r.id == row_id), None)
        if row is None:
            raise LookupError("That item isn't on the sheet any more.")
        goals = {_year(y, this_year, this_year + 60): self._amount(v, row.name) for y, v in raw.items()}
        at = unchanged(rows, row.id, goals, first, last, this_year)
        return {"years": {str(y): v for y, v in at.items()}}

    def save_goals(self, body: dict[str, Any]) -> dict[str, Any]:
        """Where things should be at the end of a year: {"goals": [{"id": 3, "year": 2030, "amount": 8000000}]}. An id of
        0 is net worth, and a null amount takes the goal off. A year that's over keeps the goal it had."""
        this_year = dates.today().year
        raw = body.get("goals")
        if not isinstance(raw, list) or not raw or len(raw) > (MAX_ROWS + 1) * 61:
            raise ValueError("There are no goals to save.")
        with self.db.writing() as conn:
            names = {NET_WORTH: "Net worth"} | {r.id: r.name for r in self._rows(conn)}
            for item in raw:
                row_id = item.get("id") if isinstance(item, dict) else None
                if isinstance(row_id, bool) or not isinstance(row_id, int) or row_id not in names:
                    raise LookupError("That item isn't on the sheet any more.")
                year = _year(item.get("year"), this_year, this_year + 60)
                if item.get("amount") is None:
                    conn.execute("DELETE FROM sheet_goals WHERE row_id = ? AND year = ?", (row_id, year))
                else:
                    conn.execute(
                        "INSERT OR REPLACE INTO sheet_goals (row_id, year, amount) VALUES (?, ?, ?)",
                        (row_id, year, self._amount(item["amount"], names[row_id])),
                    )
        return self.sheet()

    def save_rules(self, body: dict[str, Any]) -> dict[str, Any]:
        """What we assume: {"rows": [{"id", "rate_bp", "yearly", "yearly_from"}], "last_year": 2040}."""
        raw = body.get("rows") or []
        if not isinstance(raw, list):
            raise ValueError("The rows should be a list.")
        with self.db.writing() as conn:
            rows = {r.id: r for r in self._rows(conn)}
            for item in raw:
                row = rows.get(item["id"]) if isinstance(item, dict) and isinstance(item.get("id"), int) else None
                if row is None:
                    raise LookupError("That row isn't on the sheet any more.")
                now = {"rate_bp": row.rate_bp, "yearly": row.yearly, "yearly_from": row.yearly_from}
                conn.execute(
                    "UPDATE sheet_rows SET rate_bp = ?, yearly = ?, yearly_from = ? WHERE id = ?",
                    (*self._rule({**now, **item}, row.name), row.id),
                )
            self._save_settings(conn, self._checked_settings(body, self._settings(conn)))
        return self.sheet()
