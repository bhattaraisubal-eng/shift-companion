"""DuckDB connection over the files in data/.

One in-memory DuckDB database with views over the parquet/CSV files. Nothing is
copied or preprocessed: swap the parquet for real TLC files and the views still work.
"""
from __future__ import annotations

import threading
from pathlib import Path

import duckdb

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
TRIPS_FILE = DATA_DIR / "trips_hvfhv_2026-11_MOCK.parquet"

# The prototype driver works on one platform; demand stats use that platform's trips
# (same filter as zone_hour_stats.csv in data/generate.py).
PLATFORM_LICENSE = "HV0003"

_lock = threading.Lock()
_con: duckdb.DuckDBPyConnection | None = None


def _connect() -> duckdb.DuckDBPyConnection:
    con = duckdb.connect(":memory:")
    con.execute(f"CREATE VIEW trips_all AS SELECT * FROM read_parquet('{TRIPS_FILE}')")
    con.execute(
        f"CREATE VIEW trips AS SELECT * FROM trips_all WHERE hvfhs_license_num = '{PLATFORM_LICENSE}'"
    )
    con.execute(f"CREATE VIEW zones AS SELECT * FROM read_csv_auto('{DATA_DIR / 'zones.csv'}')")
    con.execute(f"CREATE VIEW events AS SELECT * FROM read_csv_auto('{DATA_DIR / 'events.csv'}')")
    con.execute(
        f"CREATE VIEW shifts AS SELECT * FROM read_csv_auto('{DATA_DIR / 'driver_shifts.csv'}')"
    )
    con.execute(
        f"CREATE VIEW zone_hour_stats_csv AS SELECT * FROM read_csv_auto('{DATA_DIR / 'zone_hour_stats.csv'}')"
    )
    return con


def query(sql: str, params: list | None = None) -> list[dict]:
    """Run a query and return rows as dicts. Thread-safe (FastAPI runs sync handlers in a pool)."""
    global _con
    with _lock:
        if _con is None:
            _con = _connect()
        cur = _con.cursor()
    rel = cur.execute(sql, params or [])
    cols = [d[0] for d in rel.description]
    return [dict(zip(cols, row)) for row in rel.fetchall()]
