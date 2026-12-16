"""Shift Companion API."""
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

DATA_DIR = Path(__file__).resolve().parents[2] / "data"

app = FastAPI(title="Shift Companion API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict:
    files = sorted(p.name for p in DATA_DIR.iterdir() if p.suffix in {".csv", ".parquet"})
    return {"status": "ok", "data_files": files}
