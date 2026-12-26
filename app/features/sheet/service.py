"""
The balance sheet: one column a year, one row for each thing owned or owed, kept the way a yearly spreadsheet is.

It holds only what's typed (a figure for a row and a year) and each row's rule for the years after (growth, what's
added). Everything else is worked out by app.features.sheet.model. Its figures are its own: it can be started from
the rest of the app's balances, but doesn't change them, and later check-ins don't change it.
"""

from __future__ import annotations

import json
import sqlite3
from typing import Any

from app.core import dates
from app.core.database import Database
from app.features.accounts.service import AccountsService
from app.features.investments.service import InvestmentsService
from app.features.networth.service import NetWorthService
from app.features.retirement.service import RetirementService
from app.features.sheet.model import KINDS, NOT_OFFSETTING, OFFSET_ACCOUNT, OFFSETTING, Row, columns

KEY = "sheet:settings"
AHEAD = 10
MAX_ROWS = 40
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
                "SELECT id, name, kind, rate_bp, yearly, yearly_from, offsets FROM sheet_rows ORDER BY sort, id"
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
        """Every row and every year's column. With no rows yet, `rows` and `years` are empty."""
        this_year = dates.today().year
        with self.db.reading() as conn:
            rows = self._rows(conn)
            settings = self._settings(conn)
        if not rows:
            return {"this_year": this_year, "rows": [], "years": []}
        first = min([this_year, *(y for r in rows for y in r.typed)])
        last = max(this_year + 1, settings.get("last_year") or this_year + AHEAD)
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
                }
                for r in rows
            ],
            "years": columns(rows, first, last, this_year, settings.get("born")),
        }

    # -- starting one --------------------------------------------------------------------------

    def start(self) -> dict[str, Any]:
        """A sheet from the rest of the app's balances today, as this year's column."""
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
        if not rows:
            raise ValueError("There's nothing in the app to start from yet. Add an account first, or load a sheet.")
        return self.load({"rows": rows, "born": people[0]["born"] if people else None})

    def load(self, body: dict[str, Any]) -> dict[str, Any]:
        """A whole sheet at once: {"born": 1990, "last_year": 2036, "rows": [{"name", "kind", "rate_bp", "yearly",
        "yearly_from", "offsets", "values": {"2025": cents}}]}. Only when there isn't one, so it can't replace one."""
        this_year = dates.today().year
        raw = body.get("rows")
        if not isinstance(raw, list) or not raw or len(raw) > MAX_ROWS:
            raise ValueError(f"A sheet needs between 1 and {MAX_ROWS} rows.")
        rows = []
        for item in raw:
            name = " ".join(str(item.get("name") or "").split())[:40] if isinstance(item, dict) else ""
            if not name:
                raise ValueError("Give every row a name.")
            if item.get("kind") not in KINDS:
                raise ValueError(f"{name}: its kind should be one of {', '.join(KINDS)}.")
            values = item.get("values") or {}
            if not isinstance(values, dict):
                raise ValueError(f"{name}: its figures should be given by year.")
            typed = {_year(y, this_year - 60, this_year + 60): self._amount(v, name) for y, v in values.items()}
            offsets = _whole(item.get("offsets", 0), 0, OFFSET_ACCOUNT, f"{name}: offsets should be 0, 1 or 2.")
            rows.append((name, item["kind"], *self._rule(item, name), offsets, typed))
        settings = self._checked_settings(body, {})
        with self.db.writing() as conn:
            if conn.execute("SELECT 1 FROM sheet_rows LIMIT 1").fetchone():
                raise ValueError("There's already a balance sheet, so nothing was loaded.")
            for sort, (*fields, typed) in enumerate(rows):
                row_id = conn.execute(
                    "INSERT INTO sheet_rows (name, kind, rate_bp, yearly, yearly_from, offsets, sort)"
                    " VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (*fields, sort),
                ).lastrowid
                conn.executemany(
                    "INSERT INTO sheet_values (row_id, year, amount) VALUES (?, ?, ?)",
                    [(row_id, y, v) for y, v in typed.items()],
                )
            self._save_settings(conn, settings)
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
