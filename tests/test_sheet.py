"""The yearly balance sheet: typed figures, the years worked out from them, and the totals. Made-up numbers."""

from __future__ import annotations

import datetime as dt
from typing import Any

from fastapi.testclient import TestClient

from app.core import dates
from tests.conftest import dollars, ok


def a_sheet() -> dict[str, Any]:
    def by_year(**figures: float) -> dict[str, int]:
        return {y[1:]: dollars(v) for y, v in figures.items()}

    return {
        "born": 1990,
        "last_year": 2030,
        "rows": [
            {"name": "Cash", "kind": "bank", "offsets": 1, "values": by_year(y2025=10000, y2026=5000)},
            {"name": "Offset", "kind": "bank", "offsets": 2, "values": by_year(y2025=0, y2026=45000, y2028=60000)},
            {"name": "Other bank", "kind": "bank", "values": by_year(y2026=1000, y2027=0)},
            {
                "name": "Super",
                "kind": "super",
                "rate_bp": 1000,
                "yearly": dollars(10000),
                "values": by_year(y2026=100000),
            },
            {
                "name": "Home",
                "kind": "home",
                "rate_bp": 200,
                "values": by_year(y2025=500000, y2026=500000, y2027=600000),
            },
            {
                "name": "Bitcoin",
                "kind": "crypto",
                "rate_bp": 2000,
                "yearly": dollars(1000),
                "yearly_from": 2028,
                "values": by_year(y2026=1000),
            },
            {
                "name": "Home loan",
                "kind": "loan",
                "rate_bp": 500,
                "yearly": dollars(20000),
                "values": by_year(y2025=310000, y2026=300000),
            },
        ],
    }


def figures(sheet: dict[str, Any], name: str) -> dict[int, float]:
    row = next(str(r["id"]) for r in sheet["rows"] if r["name"] == name)
    return {y["year"]: y["values"][row] / 100 for y in sheet["years"]}


def row_id(sheet: dict[str, Any], name: str) -> int:
    return next(int(r["id"]) for r in sheet["rows"] if r["name"] == name)


def test_no_sheet_yet(client: TestClient) -> None:
    empty: dict[str, Any] = {"this_year": 2026, "rows": [], "years": [], "goals": {}, "checked": [], "removed": []}
    empty |= {"can_start": False, "pace": {"years": {}, "items": {}}}
    assert ok(client.get("/api/sheet")) == empty
    assert client.post("/api/sheet/start").status_code == 422


def test_years_ahead_are_worked_out(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    assert [(y["year"], y["when"]) for y in s["years"]][:3] == [(2025, "past"), (2026, "now"), (2027, "ahead")]
    assert s["years"][-1]["year"] == 2030 and s["years"][0]["age"] == 35
    # Added first, then grown; a typed figure wins, and growth carries on from it.
    assert figures(s, "Super")[2025] == 0 and figures(s, "Super")[2027] == 121000
    assert figures(s, "Home")[2027] == 600000 and figures(s, "Home")[2028] == 612000
    # What's added can start later: only growth in 2027.
    assert figures(s, "Bitcoin")[2027] == 1200 and figures(s, "Bitcoin")[2028] == 2640
    # A bank balance stays where it was until another's typed.
    assert figures(s, "Offset")[2027] == 45000 and figures(s, "Offset")[2030] == 60000
    # Interest is on what the cash and offset didn't cover: 5% of 300,000 − 50,000, less 20,000 repaid.
    assert figures(s, "Home loan")[2027] == 292500


def test_the_summary_adds_up(client: TestClient) -> None:
    y = ok(client.post("/api/sheet", json=a_sheet()))["years"]
    now = y[1]
    assert now["assets"] == dollars(652000) and now["debts"] == dollars(300000) and now["net"] == dollars(352000)
    assert y[0]["growth"] is None and now["growth"] == dollars(152000) and now["growth_pct"] == 0.76
    assert now["liquid"] == dollars(52000)
    assert now["effective_mortgage"] == dollars(250000)  # the other bank isn't against the loan
    assert now["offset_pct"] == 0.15  # the offset account alone
    assert round(y[0]["offset_pct"], 4) == round(10000 / 310000, 4)  # nothing in it: whatever does offset


def test_a_loan_covered_in_full_costs_no_interest(client: TestClient) -> None:
    s = a_sheet()
    s["rows"][1]["values"]["2026"] = dollars(400000)
    got = ok(client.post("/api/sheet", json=s))
    assert figures(got, "Home loan")[2027] == 280000
    assert got["years"][1]["effective_mortgage"] == dollars(-105000)
    assert min(figures(got, "Home loan").values()) >= 0


def test_typing_a_year_moves_the_years_after(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    home = row_id(s, "Super")
    s = ok(client.put("/api/sheet/years/2026", json={"values": {str(home): dollars(110000)}}))
    assert figures(s, "Super")[2027] == 132000 and figures(s, "Cash")[2026] == 5000
    # A year ahead can be typed, then given back to the sums. This year can't be blank.
    ok(client.put("/api/sheet/years/2028", json={"values": {str(home): 0}}))
    s = ok(client.put("/api/sheet/years/2028", json={"values": {str(home): None}}))
    assert figures(s, "Super")[2028] == 156200 and home not in s["years"][3]["typed"]
    assert client.put("/api/sheet/years/2026", json={"values": {str(home): None}}).status_code == 422
    assert client.put("/api/sheet/years/2026", json={"values": {str(home): 1.5}}).status_code == 422
    assert client.put("/api/sheet/years/2026", json={"values": {"999": 1}}).status_code == 404


def test_a_year_saves_all_or_nothing(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    values = {str(row_id(s, "Cash")): dollars(7), str(row_id(s, "Super")): "lots"}
    assert client.put("/api/sheet/years/2026", json={"values": values}).status_code == 422
    assert figures(ok(client.get("/api/sheet")), "Cash")[2026] == 5000


def test_what_we_assume(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    btc = row_id(s, "Bitcoin")
    s = ok(client.put("/api/sheet/rules", json={"rows": [{"id": btc, "rate_bp": 0}], "last_year": 2035}))
    assert figures(s, "Bitcoin")[2027] == 1000 and figures(s, "Bitcoin")[2028] == 2000
    assert s["years"][-1]["year"] == 2035 and s["years"][0]["age"] == 35
    assert client.put("/api/sheet/rules", json={"rows": [{"id": btc, "rate_bp": 99999}]}).status_code == 422


def test_a_sheet_is_never_replaced(client: TestClient) -> None:
    ok(client.post("/api/sheet", json=a_sheet()))
    assert client.post("/api/sheet", json=a_sheet()).status_code == 422
    assert len(ok(client.get("/api/sheet"))["rows"]) == 7
    assert client.post("/api/sheet", json={"rows": [{"name": "Boat", "kind": "boat"}]}).status_code == 422


def test_starting_from_the_app(client: TestClient, household: dict) -> None:
    assert ok(client.get("/api/sheet"))["can_start"] is True
    ok(client.post("/api/networth/assets", json={"kind": "home", "value": dollars(760000)}))
    s = ok(client.post("/api/sheet/start"))
    now = next(y for y in s["years"] if y["when"] == "now")
    overview = ok(client.get("/api/accounts"))
    assert now["net"] == dollars(760000) + overview["total"] - overview["loan"]["balance"]
    assert figures(s, "Home loan")[2026] == overview["loan"]["balance"] / 100
    assert s["years"][0]["year"] == 2026 and s["years"][-1]["year"] == 2036


def test_adding_an_item(client: TestClient) -> None:
    # The first one starts a sheet.
    s = ok(client.post("/api/sheet/rows", json={"name": " Car ", "kind": "other", "amount": 2000000, "rate_bp": -1000}))
    assert figures(s, "Car")[2026] == 20000 and figures(s, "Car")[2027] == 18000
    s = ok(client.post("/api/sheet/rows", json={"name": "Car loan", "kind": "debt", "amount": 500000, "offsets": 2}))
    assert [r["name"] for r in s["rows"]] == ["Car", "Car loan"] and s["rows"][1]["offsets"] == 0
    assert s["years"][0]["net"] == 1500000
    for wrong in ({"name": "car", "kind": "other"}, {"name": "", "kind": "other"}, {"name": "Boat", "kind": "boat"}):
        assert client.post("/api/sheet/rows", json=wrong).status_code == 422


def test_changing_an_item(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    cash = row_id(s, "Cash")
    s = ok(client.put(f"/api/sheet/rows/{cash}", json={"name": "Everyday", "offsets": 0}))
    assert figures(s, "Everyday")[2025] == 10000 and s["years"][1]["effective_mortgage"] == dollars(255000)
    assert client.put(f"/api/sheet/rows/{cash}", json={"kind": "debt"}).status_code == 422
    assert client.put(f"/api/sheet/rows/{cash}", json={"name": "Super"}).status_code == 422
    assert client.put("/api/sheet/rows/999", json={"name": "X"}).status_code == 404


def test_a_finished_item_keeps_its_past(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    was = [y["net"] for y in s["years"]]
    loan = row_id(s, "Home loan")
    s = ok(client.put(f"/api/sheet/rows/{loan}", json={"ended": 2026}))
    assert figures(s, "Home loan")[2025] == 310000 and set(list(figures(s, "Home loan").values())[1:]) == {0}
    assert s["years"][0]["net"] == was[0] and loan not in s["years"][1]["typed"]
    s = ok(client.put(f"/api/sheet/rows/{loan}", json={"ended": None}))
    assert [y["net"] for y in s["years"]] == was


def test_a_removed_item_can_be_put_back(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    was = [y["net"] for y in s["years"]]
    home = row_id(s, "Home")
    s = ok(client.put(f"/api/sheet/rows/{home}", json={"removed": True}))
    assert s["years"][0]["net"] == was[0] - dollars(500000)
    assert s["removed"] == [{"id": home, "name": "Home", "kind": "home"}]
    assert client.put("/api/sheet/years/2026", json={"values": {str(home): 1}}).status_code == 404
    s = ok(client.put(f"/api/sheet/rows/{home}", json={"removed": False}))
    assert [y["net"] for y in s["years"]] == was and s["removed"] == []


def test_the_offset(client: TestClient) -> None:
    ok(client.post("/api/sheet", json=a_sheet()))
    o = ok(client.get("/api/sheet/offset"))
    y = {c["year"]: c for c in o["years"]}
    assert o["against"] == ["Cash", "Offset"] and o["loan"] == {
        "name": "Home loan",
        "rate_bp": 500,
        "yearly": dollars(20000),
    }
    assert y[2025]["interest"] is None
    # 2027: 5% on the $250,000 that $50,000 doesn't cover, which saves 5% of that.
    assert (y[2027]["interest"], y[2027]["saved"], y[2027]["repaid"]) == (dollars(12500), dollars(2500), dollars(7500))
    # A typed balance doesn't say why it moved.
    assert y[2026]["repaid"] is None and y[2026]["interest"] == dollars(15000)
    # It's the same loan as the sheet's, and nothing is left out of a year's repayments.
    sheet = ok(client.get("/api/sheet"))
    assert [c["loan"] for c in o["years"]] == [c["groups"]["loan"] for c in sheet["years"]]
    assert [c["effective"] for c in o["years"]] == [c["effective_mortgage"] for c in sheet["years"]]
    for c in o["years"][2:]:
        assert abs(c["interest"] + c["repaid"] - dollars(20000)) <= 1
    # Met after the sheet's last year.
    assert o["covered"] > 2030 and max(y) == 2030


def test_what_if_the_offset(client: TestClient) -> None:
    ok(client.post("/api/sheet", json=a_sheet()))
    base = ok(client.get("/api/sheet/offset"))
    more = ok(client.get("/api/sheet/offset", params={"extra": dollars(70000)}))
    was, now = ({c["year"]: c for c in o["years"]} for o in (base, more))
    assert now[2026] == was[2026] and now[2027]["against"] == was[2027]["against"] + dollars(70000)
    assert now[2030]["against"] == was[2030]["against"] + dollars(280000)
    assert more["covered"] == 2029 < base["covered"]
    dearer = ok(client.get("/api/sheet/offset", params={"rate_bp": 800, "yearly": dollars(30000)}))
    late = {c["year"]: c for c in dearer["years"]}
    assert late[2026] == was[2026] and late[2027]["interest"] == dollars(20000)
    assert late[2027]["repaid"] == dollars(10000)
    # Trying something changes nothing.
    assert ok(client.get("/api/sheet/offset")) == base
    assert client.get("/api/sheet/offset", params={"rate_bp": -1}).status_code == 422


def test_the_offset_without_a_loan(client: TestClient) -> None:
    assert ok(client.get("/api/sheet/offset"))["years"] == []
    ok(client.post("/api/sheet/rows", json={"name": "Cash", "kind": "bank", "amount": 100, "offsets": 1}))
    o = ok(client.get("/api/sheet/offset"))
    assert o["years"] == [] and o["covered"] is None and o["loan"] is None


def test_what_if_the_whole_sheet(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    same = ok(client.post("/api/sheet/try", json={}))
    assert same["years"] == s["years"] and same["covered"] == ok(client.get("/api/sheet/offset"))["covered"]

    def tried(**change: Any) -> dict[int, dict[str, Any]]:
        out = ok(client.post("/api/sheet/try", json=change))
        return {y["year"]: y for y in out["years"]}

    was = {y["year"]: y for y in s["years"]}
    home, super_, loan = (row_id(s, n) for n in ("Home", "Super", "Home loan"))
    # Growth moves the years that are worked out, from next year on.
    t = tried(rows=[{"id": super_, "rate_bp": 0, "yearly": 0}])
    assert t[2026] == was[2026] and t[2030]["values"][str(super_)] == dollars(100000)
    # A planned figure is a slider of its own, and growth carries on from it.
    t = tried(rows=[{"id": home, "planned": dollars(700000)}])
    assert t[2027]["net"] == was[2027]["net"] + dollars(100000)
    assert t[2028]["values"][str(home)] == dollars(714000)
    # More savings count, and save interest on the loan from the year after.
    t = tried(extra=dollars(10000))
    assert t[2027]["net"] == was[2027]["net"] + dollars(10000)
    assert t[2028]["net"] == was[2028]["net"] + dollars(20500)
    # The loan's the same one the offset page tries.
    t = tried(rows=[{"id": loan, "rate_bp": 800}])
    o = ok(client.get("/api/sheet/offset", params={"rate_bp": 800}))
    assert [y["groups"]["loan"] for y in t.values()] == [y["loan"] for y in o["years"]]
    assert ok(client.get("/api/sheet")) == s
    assert client.post("/api/sheet/try", json={"rows": [{"id": super_, "planned": 1}]}).status_code == 422
    assert client.post("/api/sheet/try", json={"rows": [{"id": 999}]}).status_code == 404


def test_goals_stay_put_while_the_figures_come_in(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    assert s["goals"] == {} and s["checked"] == [2025, 2026]
    home = row_id(s, "Home")

    def goal(row: int, year: int, amount: int | None) -> dict[str, Any]:
        return {"id": row, "year": year, "amount": amount}

    set_ = [goal(0, 2027, dollars(500000)), goal(home, 2027, dollars(600000)), goal(home, 2028, dollars(620000))]
    s2 = ok(client.put("/api/sheet/goals", json={"goals": set_}))
    assert s2["goals"] == {
        "0": {"2027": dollars(500000)},
        str(home): {"2027": dollars(600000), "2028": dollars(620000)},
    }
    assert s2["years"] == s["years"]
    assert (
        "2028" not in ok(client.put("/api/sheet/goals", json={"goals": [goal(home, 2028, None)]}))["goals"][str(home)]
    )
    for bad, status in ((goal(0, 2025, 1), 422), (goal(999, 2027, 1), 404), (goal(0, 2027, 10**14), 422)):
        assert client.put("/api/sheet/goals", json={"goals": [bad]}).status_code == status
    assert client.put("/api/sheet/goals", json={"goals": []}).status_code == 422

    # A plan for next year doesn't make it checked. Once it's here, typing its balances does, and the goal stays.
    assert ok(client.put("/api/sheet/years/2027", json={"values": {str(home): dollars(590000)}}))["checked"] == [
        2025,
        2026,
    ]
    dates.set_today(dt.date(2027, 12, 31))
    assert ok(client.get("/api/sheet"))["checked"] == [2025, 2026]
    s3 = ok(client.put("/api/sheet/years/2027", json={"values": {str(home): dollars(570000)}}))
    assert s3["checked"] == [2025, 2026, 2027] and figures(s3, "Home")[2027] == 570000
    assert s3["goals"][str(home)] == {"2027": dollars(600000)}
    # An item that's removed takes its goals with it, and brings them back.
    assert str(home) not in ok(client.put(f"/api/sheet/rows/{home}", json={"removed": True}))["goals"]
    assert str(home) in ok(client.put(f"/api/sheet/rows/{home}", json={"removed": False}))["goals"]


def test_goals_are_guided_by_where_things_land_anyway(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    loan = row_id(s, "Home loan")

    def guide(item: int, **goals: int) -> dict[str, int]:
        body = {"id": item, "goals": {y[1:]: dollars(v) for y, v in goals.items()}}
        return dict(ok(client.post("/api/sheet/goals/guide", json=body))["years"])

    # $300,000 at 5% with $50,000 offsetting it: $12,500 of interest, and $20,000 repaid.
    same = guide(loan)
    assert same["2026"] == dollars(300000) and same["2027"] == dollars(292500)
    assert same == {str(y["year"]): y["values"][str(loan)] for y in s["years"] if y["year"] >= 2026}
    # A better goal is where the next year carries on from: $280,000 and $11,500 of interest.
    assert guide(loan, y2027=280000)["2027"] == dollars(292500)
    assert guide(loan, y2027=280000)["2028"] == dollars(271500)
    # One it would beat anyway changes nothing.
    assert guide(loan, y2027=299000) == same
    # Something owned goes the other way.
    super_ = row_id(s, "Super")
    assert guide(super_, y2027=130000)["2028"] == dollars(154000)
    assert guide(super_, y2027=110000) == guide(super_)
    assert guide(0) == {str(y["year"]): y["net"] for y in s["years"] if y["year"] >= 2026}
    assert client.post("/api/sheet/goals/guide", json={"id": 999}).status_code == 404
    assert ok(client.get("/api/sheet")) == s


def test_the_pace_money_is_really_moving_at(client: TestClient) -> None:
    dates.set_today(dt.date(2026, 11, 1))
    s = ok(client.post("/api/sheet", json=a_sheet()))
    offset_, loan, super_ = str(row_id(s, "Offset")), str(row_id(s, "Home loan")), str(row_id(s, "Super"))
    # One update isn't a pace, and a house or super never has one.
    assert s["pace"]["years"] == {} and str(row_id(s, "Home")) not in s["pace"]["items"]
    assert s["pace"]["items"][offset_] == {
        "fortnight": None,
        "points": [{"date": "2026-11-01", "amount": dollars(45000)}],
    }

    def update(day: dt.date, **values: float) -> dict[str, Any]:
        dates.set_today(day)
        ids = {"offset": offset_, "loan": loan}
        body = {"values": {ids[k]: dollars(v) for k, v in values.items()}}
        return dict(ok(client.put("/api/sheet/years/2026", json=body)))

    # $1,000 a fortnight, twice: three updates over four weeks.
    assert update(dt.date(2026, 11, 15), offset=46000)["pace"]["years"] == {}
    s = update(dt.date(2026, 11, 29), offset=47000)
    items, years = s["pace"]["items"], s["pace"]["years"]
    assert items[offset_]["fortnight"] == dollars(1000)
    # The loan was saved with it and hasn't moved, which is a pace too.
    assert len(items[loan]["points"]) == 3 and items[loan]["fortnight"] == 0
    # 32 days to the end of the year, then 365 more, whatever the sheet had planned for 2028.
    assert years["2026"][offset_] == round(4700000 + 100000 / 14 * 32)
    assert years["2027"][offset_] == round(4700000 + 100000 / 14 * 397)
    assert years["2028"][offset_] == round(4700000 + 100000 / 14 * 763)
    # Super keeps the sheet's growth, and the sheet's own years don't change.
    assert years["2027"][super_] == dollars(121000)
    assert figures(s, "Offset")[2028] == 60000
    at = years["2027"]
    assert at["0"] == sum(-at[str(r["id"])] if r["owed"] else at[str(r["id"])] for r in s["rows"])

    # A loan coming down $1,400 in 28 days: about $18,250 a year, on top of its interest.
    s = update(dt.date(2026, 12, 27), loan=298600)
    paid = s["pace"]["items"][loan]["fortnight"]
    assert paid == round(-140000 / 56 * 14)
    assert s["pace"]["years"]["2027"][loan] < s["pace"]["years"]["2026"][loan] < dollars(298600)

    # An older balance counts, and can be forgotten. The sheet's figure stays.
    body = {"id": int(offset_), "date": "2026-10-04", "amount": dollars(40000)}
    s = ok(client.post("/api/sheet/moves", json=body))
    assert s["pace"]["items"][offset_]["points"][0]["date"] == "2026-10-04" and figures(s, "Offset")[2026] == 47000
    s = ok(client.post("/api/sheet/moves", json=body | {"amount": None}))
    assert s["pace"]["items"][offset_]["points"][0]["date"] == "2026-11-01"
    for bad, status in (({"date": "2026-12-27"}, 422), ({"date": "soon"}, 422), ({"id": 999}, 404)):
        assert client.post("/api/sheet/moves", json=body | bad).status_code == status


def test_when_we_could_stop_work(client: TestClient) -> None:
    dates.set_today(dt.date(2026, 12, 1))
    assert ok(client.get("/api/sheet/stop"))["needs"] == ["sheet", "born", "spend"]
    # Flat money, so the sums are plain: $400,000 of shares, $600,000 of super, $100,000 owed. 50 this year.
    sheet = {
        "born": 1976,
        "last_year": 2030,
        "rows": [
            {"name": "Shares", "kind": "shares", "yearly": dollars(50000), "values": {"2026": dollars(400000)}},
            {"name": "Super", "kind": "super", "values": {"2026": dollars(600000)}},
            {"name": "Home", "kind": "home", "values": {"2026": dollars(900000)}},
            {"name": "Car", "kind": "other", "values": {"2026": dollars(30000)}},
            {"name": "Home loan", "kind": "loan", "yearly": dollars(10000), "values": {"2026": dollars(100000)}},
        ],
    }
    ok(client.post("/api/sheet", json=sheet))
    assert ok(client.get("/api/sheet/stop"))["needs"] == ["spend"]
    flat = {"spend": dollars(40000), "until": 80, "growth_bp": 0, "inflation_bp": 0}
    s = ok(client.put("/api/sheet/stop", json=flat))
    can = {o["year"]: o["spend"] for o in s["options"]}
    # Stopping now leaves $300,000 for the nine years before super opens, and $900,000 for all thirty: the least wins.
    assert can[2026] == dollars(30000)
    # A year on: $450,000 less $90,000 owed. $960,000 over 29 years is less than $360,000 over eight.
    assert can[2027] == int(dollars(960000) / 29)
    assert s["earliest"] == next(y for y, v in can.items() if v >= dollars(40000)) == s["year"] and not s["runs_out"]
    by_year = {y["year"]: y for y in s["years"]}
    assert by_year[s["year"]]["debts"] > 0 and by_year[s["year"] + 1]["debts"] == 0
    assert by_year[2056]["age"] == 80 and by_year[2056]["short"] == 0 and by_year[2056]["super"] >= 0

    # Too soon: savings are gone in 2034, two years before super opens, and super still pays from 60.
    s = ok(client.get("/api/sheet/stop", params={"year": 2026}))
    by_year = {y["year"]: y for y in s["years"]}
    assert s["runs_out"] == 2034 and by_year[2034]["short"] == dollars(20000)
    assert by_year[2035]["super"] == dollars(600000) and by_year[2036]["drawn"] == dollars(40000)

    # Whatever the rates, spending exactly the most lasts to the end, and a little more doesn't.
    for rates in ({"growth_bp": 600, "inflation_bp": 250}, {"growth_bp": 200, "inflation_bp": 400}):
        for year in (2028, 2033, 2040):
            q = rates | {"year": year}
            most = {o["year"]: o["spend"] for o in ok(client.get("/api/sheet/stop", params=q))["options"]}[year]
            assert ok(client.get("/api/sheet/stop", params=q | {"spend": most}))["runs_out"] is None
            assert ok(client.get("/api/sheet/stop", params=q | {"spend": most + dollars(100)}))["runs_out"]
    # Trying things out saved nothing, and other settings leave the plan alone.
    ok(client.put("/api/sheet/rules", json={"last_year": 2035}))
    assert ok(client.get("/api/sheet/stop"))["plan"] == flat
    for bad in ({"spend": 0}, {"until": 20}, {"growth_bp": 9000}, {"born": 3000}):
        assert client.put("/api/sheet/stop", json=bad).status_code == 422
    assert client.get("/api/sheet/stop", params={"year": 2020}).status_code == 422


def test_planned_savings_carry_on_past_the_sheet(client: TestClient) -> None:
    dates.set_today(dt.date(2026, 12, 1))
    row = {"name": "Savings", "kind": "bank", "values": {"2026": dollars(10000), "2027": 0, "2028": dollars(30000)}}
    ok(client.post("/api/sheet", json={"born": 1990, "last_year": 2028, "rows": [row]}))
    q = {"spend": dollars(1), "inflation_bp": 0, "growth_bp": 0, "year": 2030}
    years = ok(client.get("/api/sheet/stop", params=q))["years"]
    assert [y["savings"] for y in years[:5]] == [dollars(v) for v in (10000, 0, 30000, 40000, 50000)]


def test_a_high_growth_rate_stops_with_the_sheet(client: TestClient) -> None:
    dates.set_today(dt.date(2026, 12, 1))
    row = {"name": "Coins", "kind": "crypto", "rate_bp": 5000, "values": {"2026": dollars(1000)}}
    ok(client.post("/api/sheet", json={"born": 1990, "last_year": 2028, "rows": [row]}))
    q = {"spend": dollars(1), "inflation_bp": 0, "growth_bp": 1000, "year": 2030}
    years = ok(client.get("/api/sheet/stop", params=q))["years"]
    assert [y["savings"] for y in years[:5]] == [dollars(v) for v in (1000, 1500, 2250, 2475, 2722.5)]


def test_keeping_a_what_if(client: TestClient) -> None:
    s = ok(client.post("/api/sheet", json=a_sheet()))
    cash, account, home, super_, loan = (row_id(s, n) for n in ("Cash", "Offset", "Home", "Super", "Home loan"))
    change = {
        "extra": dollars(10000),
        "rows": [
            {"id": home, "planned": dollars(700000)},
            {"id": super_, "rate_bp": 500, "yearly": dollars(20000)},
            {"id": loan, "rate_bp": 700},
        ],
    }
    tried = ok(client.post("/api/sheet/try", json=change))["years"]
    # What's kept is what was shown, whichever account the extra goes into: one with a plan typed, or one without.
    for into in (account, cash):
        kept = ok(client.post("/api/sheet/keep", json=change | {"as": "sheet", "into": into}))
        assert [y["net"] for y in kept["years"]] == [y["net"] for y in tried]
        assert [y["groups"] for y in kept["years"]] == [y["groups"] for y in tried]
        assert ok(client.post("/api/sheet/keep/undo")) == s
    assert client.post("/api/sheet/keep/undo").status_code == 404
    # With no account to take it, it's an item of its own.
    kept = ok(client.post("/api/sheet/keep", json=change | {"as": "sheet", "into": None}))
    assert kept["rows"][-1]["name"] == "Extra savings" and [y["net"] for y in kept["years"]] == [
        y["net"] for y in tried
    ]
    assert ok(client.post("/api/sheet/keep/undo")) == s

    # As goals, the sheet stays as it is. Something else's goals are left alone, and undo brings back what was there.
    mine = [{"id": 0, "year": 2027, "amount": dollars(1)}, {"id": cash, "year": 2028, "amount": dollars(2)}]
    s = ok(client.put("/api/sheet/goals", json={"goals": mine}))
    goals = change | {"as": "goals", "into": account}
    look = ok(client.post("/api/sheet/keep", json=goals | {"look": True}))
    assert look == {"items": ["Offset", "Super", "Home", "Home loan"], "first": 2027, "last": 2030, "replaces": 1}
    assert ok(client.get("/api/sheet")) == s
    kept = ok(client.post("/api/sheet/keep", json=goals))
    assert kept["years"] == s["years"] and kept["goals"][str(cash)] == {"2028": dollars(2)}
    for y in tried:
        if y["when"] == "ahead":
            assert abs(kept["goals"]["0"][str(y["year"])] - y["net"]) <= 50
    assert set(kept["goals"]) == {"0", *(str(i) for i in (cash, account, super_, home, loan))}
    assert ok(client.post("/api/sheet/keep/undo")) == s

    for bad, status in (
        ({}, 422),
        ({"as": "sheet", "look": True}, 422),
        ({"as": "sheet", "extra": 0, "rows": []}, 422),
        ({"as": "sheet", "into": home}, 404),
    ):
        assert client.post("/api/sheet/keep", json=({**change, **bad})).status_code == status


def test_keeping_extra_before_an_accounts_own_savings_start(client: TestClient) -> None:
    row = {
        "name": "Savings",
        "kind": "bank",
        "offsets": 1,
        "yearly": dollars(1000),
        "yearly_from": 2029,
        "values": {"2026": dollars(5000)},
    }
    s = ok(client.post("/api/sheet", json={"last_year": 2031, "rows": [row]}))
    body = {"as": "sheet", "extra": dollars(100), "into": s["rows"][0]["id"]}
    kept = ok(client.post("/api/sheet/keep", json=body))
    assert [y["net"] for y in kept["years"]] == [dollars(v) for v in (5000, 5100, 5200, 6300, 7400, 8500)]
