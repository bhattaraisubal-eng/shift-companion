"""Shift Companion API."""
from __future__ import annotations

import inspect
from datetime import datetime

from fastapi import Body, FastAPI, HTTPException
from pydantic import BaseModel
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware

from . import tools as T
from .db import DATA_DIR
from .assistant import AssistantError, build_context, get_assistant
from .proactive import proactive as proactive_tips
from . import features as F

app = FastAPI(title="Shift Companion API", version="0.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _now(now: str | None) -> datetime:
    try:
        return T.parse_now(now)
    except ValueError as e:
        raise HTTPException(400, f"bad 'now': {e}") from e


@app.get("/api/health")
def health() -> dict:
    files = sorted(p.name for p in DATA_DIR.iterdir() if p.suffix in {".csv", ".parquet"})
    return {"status": "ok", "data_files": files}


@app.get("/api/defaults")
def defaults() -> dict:
    """Demo clock and driver the app opens with."""
    return {"now": T.DEFAULT_NOW.isoformat(timespec="minutes"), "driver_id": T.DEFAULT_DRIVER}


@app.get("/api/drivers")
def drivers() -> list[dict]:
    return jsonable_encoder(T.list_drivers())


@app.get("/api/state")
def state(driver_id: str = T.DEFAULT_DRIVER, now: str | None = None) -> dict:
    """Top-bar state for the demo clock: online time, today's pay, current zone."""
    return jsonable_encoder(T.shift_summary(driver_id, _now(now)))


@app.get("/api/map")
def map_layer(now: str | None = None) -> dict:
    """Demand circles for the demo clock's weekday and hour."""
    n = _now(now)
    return jsonable_encoder(T.map_layer(T.WEEKDAYS[n.weekday()], n.hour, n))


@app.get("/api/proactive")
def proactive(driver_id: str = T.DEFAULT_DRIVER, now: str | None = None) -> dict:
    """Proactive tip candidates, best first. The app hides dismissed ones for 30 min."""
    return jsonable_encoder(proactive_tips(_now(now), driver_id))


@app.get("/api/trip")
def trip(driver_id: str = T.DEFAULT_DRIVER, now: str | None = None, index: int = -1) -> dict:
    """Trip pay explained (screen 3): the trip, the one before, deltas, tonight's averages."""
    return jsonable_encoder(T.explain_trip_pay(driver_id, index, _now(now)))


@app.get("/api/trips")
def trips(driver_id: str = T.DEFAULT_DRIVER, now: str | None = None) -> dict:
    """Tonight's completed trips, newest first."""
    return jsonable_encoder(F.shift_trips(driver_id, _now(now)))


@app.get("/api/recap")
def recap(driver_id: str = T.DEFAULT_DRIVER, now: str | None = None) -> dict:
    """Shift recap: totals, best/weakest trip, pay by hour, comparison with past same weekdays."""
    return jsonable_encoder(F.shift_recap(driver_id, _now(now)))


@app.get("/api/plan")
def plan(weekday: str, now: str | None = None) -> dict:
    """Hour-by-hour demand and pay for a weekday, from past trips before the demo clock."""
    try:
        return jsonable_encoder(F.plan_day(weekday, _now(now)))
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@app.get("/api/tools")
def list_tools() -> dict:
    return {name: str(inspect.signature(fn)) for name, fn in T.TOOLS.items()}


@app.post("/api/tools/{name}")
def call_tool(name: str, args: dict = Body(default={})) -> dict:
    """Call a tool directly with JSON args (the assistant uses the same functions)."""
    fn = T.TOOLS.get(name)
    if fn is None:
        raise HTTPException(404, f"unknown tool {name!r}; have {sorted(T.TOOLS)}")
    try:
        if "as_of" in args and isinstance(args["as_of"], str) and name != "shift_summary":
            args["as_of"] = T.parse_now(args["as_of"])
        return jsonable_encoder(fn(**args))
    except (TypeError, ValueError) as e:
        raise HTTPException(400, str(e)) from e


class Turn(BaseModel):
    q: str
    a: str


class AskRequest(BaseModel):
    question: str
    now: str | None = None
    driver_id: str = T.DEFAULT_DRIVER
    moving: bool = False
    screen: str = "map"
    # Earlier turns, oldest first, for follow-up questions ("how far is it?"). Text only.
    history: list[Turn] = []


@app.post("/api/ask")
def ask(req: AskRequest) -> dict:
    """Ask the assistant. Returns the answer plus the full trace (tool calls, checks)."""
    if not req.question.strip():
        raise HTTPException(400, "empty question")
    ctx = build_context(_now(req.now), req.driver_id, req.moving, req.screen,
                        history=[(t.q, t.a) for t in req.history[-3:]])
    try:
        assistant = get_assistant()
        return assistant.ask(req.question.strip(), ctx).to_dict()
    except AssistantError as e:
        raise HTTPException(503, str(e)) from e
