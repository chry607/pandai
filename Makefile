# Needs what the README's "On your computer" sets up.
PY = .venv/bin/python

.PHONY: demo test migrate

demo: ## the whole platform on this computer with demo data: http://localhost:3100
	$(PY) dev/demo.py $(ARGS)

test: ## every check; the API tests run against a throwaway Postgres
	TEST_DATABASE_URL=$$($(PY) dev/pg.py icaic_test) $(PY) -m pytest -q api/tests grader/tests
	uvx ruff check
	cd web && npx next typegen && npx tsc --noEmit && npm run lint

migrate: ## apply api/schema.sql to $$DATABASE_URL; safe to repeat
	cd api && ../$(PY) admin.py migrate
