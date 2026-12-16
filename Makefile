# Shift Companion — dev commands
PY := .venv/bin/python
PIP := .venv/bin/pip

.PHONY: setup dev backend frontend test eval

setup:            ## one-time install (Python 3.12 venv + npm)
	test -d .venv || python3.12 -m venv .venv
	$(PIP) install -q -r backend/requirements.txt
	cd frontend && npm install

backend:          ## API on :8000
	cd backend && ../$(PY) -m uvicorn app.main:app --reload --port 8000

frontend:         ## UI on :5173 (proxies /api to :8000)
	cd frontend && npm run dev

dev:              ## both, Ctrl-C stops both
	$(MAKE) -j2 backend frontend

test:
	cd backend && ../$(PY) -m pytest -q

eval:
	$(PY) evals/run.py
