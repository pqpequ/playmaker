.PHONY: up down etl logs test-etl test-web

up:
	docker compose up --build

down:
	docker compose down

etl:
	docker compose run --rm etl

logs:
	docker compose logs -f

test-etl:
	cd pipeline && uv run pytest

test-web:
	cd web && npm run typecheck && npm test
