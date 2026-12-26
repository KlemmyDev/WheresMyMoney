"""The yearly balance sheet: /api/sheet."""

from __future__ import annotations

from fastapi import APIRouter

from app.dependencies import JsonBody, ServicesDep, run

router = APIRouter(prefix="/api/sheet")


@router.get("")
async def sheet(svc: ServicesDep):
    """Every row, and every year's figures and totals: what was typed, and the years ahead worked out."""
    return await run(svc.sheet.sheet)


@router.post("/start")
async def start(svc: ServicesDep):
    """Start a sheet from the rest of the app's balances today."""
    return await run(svc.sheet.start)


@router.post("")
async def load(svc: ServicesDep, body: JsonBody):
    """Load a whole sheet (see SheetService.load). Refused when there's one already."""
    return await run(svc.sheet.load, body)


@router.get("/offset")
async def offset(svc: ServicesDep, extra: int = 0, rate_bp: int | None = None, yearly: int | None = None):
    """The home loan against what offsets it, by year; with a what-if: ?extra=500000&rate_bp=550&yearly=3000000."""
    return await run(svc.sheet.offset, extra, rate_bp, yearly)


@router.get("/stop")
async def stop(
    svc: ServicesDep,
    year: int | None = None,
    spend: int | None = None,
    until: int | None = None,
    growth_bp: int | None = None,
    inflation_bp: int | None = None,
):
    """When we could stop work, and the money year by year if we did; with a what-if: ?spend=7000000&year=2040."""
    tried = {"spend": spend, "until": until, "growth_bp": growth_bp, "inflation_bp": inflation_bp}
    return await run(lambda: svc.sheet.stop(year, **tried))


@router.put("/stop")
async def save_stop(svc: ServicesDep, body: JsonBody):
    """Keep the plan for stopping work: {"spend": 7000000, "born": 1990}."""
    return await run(svc.sheet.save_stop, body)


@router.post("/try")
async def try_out(svc: ServicesDep, body: JsonBody):
    """What if, saving nothing: {"extra": 500000, "rows": [{"id": 3, "rate_bp": 700, "yearly": 100000}]}."""
    return await run(svc.sheet.try_out, body)


@router.post("/keep")
async def keep(svc: ServicesDep, body: JsonBody):
    """Keep a what-if, on the sheet or as goals: {"as": "sheet", "into": 2, "extra": 500000, "rows": [...]}."""
    return await run(svc.sheet.keep, body)


@router.post("/keep/undo")
async def undo_keep(svc: ServicesDep):
    """Put back what the last kept what-if changed."""
    return await run(svc.sheet.undo_keep)


@router.post("/rows")
async def add_row(svc: ServicesDep, body: JsonBody):
    """Add something owned or owed: {"name": "Car", "kind": "other", "amount": 2700000}."""
    return await run(svc.sheet.add_row, body)


@router.put("/rows/{row_id}")
async def save_row(svc: ServicesDep, row_id: int, body: JsonBody):
    """Change an item, finish it ({"ended": 2026}), remove it ({"removed": true}) or put it back."""
    return await run(svc.sheet.save_row, row_id, body)


@router.put("/years/{year}")
async def save_year(svc: ServicesDep, year: int, body: JsonBody):
    """Type a year's figures: {"values": {"3": 8000000}}, in cents by row."""
    return await run(svc.sheet.save_year, year, body)


@router.post("/moves")
async def save_move(svc: ServicesDep, body: JsonBody):
    """What an item was on an earlier day: {"id": 3, "date": "2026-11-28", "amount": 8000000}; null forgets it."""
    return await run(svc.sheet.save_move, body)


@router.post("/goals/guide")
async def guide(svc: ServicesDep, body: JsonBody):
    """Where something lands each year if nothing changes: {"id": 3, "goals": {"2027": 8000000}}. Saves nothing."""
    return await run(svc.sheet.guide, body)


@router.put("/goals")
async def save_goals(svc: ServicesDep, body: JsonBody):
    """Set goals: {"goals": [{"id": 3, "year": 2030, "amount": 8000000}]}; id 0 is net worth."""
    return await run(svc.sheet.save_goals, body)


@router.put("/rules")
async def save_rules(svc: ServicesDep, body: JsonBody):
    """How each row grows in the years ahead: {"rows": [{"id": 3, "rate_bp": 200, "yearly": 0}]}."""
    return await run(svc.sheet.save_rules, body)
