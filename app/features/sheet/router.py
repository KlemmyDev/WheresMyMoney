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


@router.put("/years/{year}")
async def save_year(svc: ServicesDep, year: int, body: JsonBody):
    """Type a year's figures: {"values": {"3": 8000000}}, in cents by row."""
    return await run(svc.sheet.save_year, year, body)


@router.put("/rules")
async def save_rules(svc: ServicesDep, body: JsonBody):
    """How each row grows in the years ahead: {"rows": [{"id": 3, "rate_bp": 200, "yearly": 0}]}."""
    return await run(svc.sheet.save_rules, body)
