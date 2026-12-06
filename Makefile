.PHONY: up down build logs test lint local

# One-command full stack launch (PostgreSQL, Redis, Ollama, FastAPI, Next.js 15)
up:
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f

# One-command local backend + frontend dev launch
local:
	bash scripts/run-local.sh

test:
	PYTHONPATH=backend python3 scripts/run_tests_with_coverage.py

lint:
	cd backend && ruff check app tests
	cd frontend && npm run lint && npm run typecheck
