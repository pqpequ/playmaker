"""CLI entrypoint for the Playmaker ETL pipeline (`python -m playmaker_etl.cli`)."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from typing import Sequence

import psycopg

from playmaker_etl.config import PipelineConfig
from playmaker_etl.loader import apply_migrations, load_dataset
from playmaker_etl.sources import open_source
from playmaker_etl.transform import transform_all

logger = logging.getLogger("playmaker_etl")


def _configure_logging() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
        stream=sys.stderr,
    )


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="playmaker-etl",
        description="Playmaker PostgreSQL migration and nightly ETL runner.",
    )
    parser.add_argument(
        "command",
        nargs="?",
        default="run",
        choices=("run", "migrate", "load"),
        help="Command to execute: 'migrate', 'load', or 'run' (migrate + load, default).",
    )
    parser.add_argument("--database-url", default=None, help="PostgreSQL connection string (overrides DATABASE_URL).")
    parser.add_argument("--data-source", default=None, help="Local directory or gs:// URI (overrides DATA_SOURCE).")
    parser.add_argument("--as-of-date", default=None, help="Reference YYYY-MM-DD or 'auto' (overrides AS_OF_DATE).")
    parser.add_argument("--migrations-dir", default=None, help="Path to SQL migrations directory (overrides MIGRATIONS_DIR).")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    _configure_logging()
    args = _build_parser().parse_args(argv)

    try:
        config = PipelineConfig.from_env(
            database_url=args.database_url,
            data_source=args.data_source,
            as_of_date=args.as_of_date,
            migrations_dir=args.migrations_dir,
        )

        # Extract & transform completely in memory before opening DB write transaction
        dataset = None
        if args.command in ("run", "load"):
            logger.info("Reading source data from %s", config.data_source)
            source = open_source(config.data_source)
            dataset = transform_all(source)
            logger.info(
                "Transformed %d orders, %d fans, %d email events, %d correction(s)",
                len(dataset.fact_order_lines),
                len(dataset.dim_fans),
                len(dataset.fact_email_events),
                len(dataset.applied_corrections),
            )

        with psycopg.connect(config.database_url) as conn:
            applied_migrations: list[str] = []
            if args.command in ("run", "migrate"):
                applied_migrations = apply_migrations(conn, config.migrations_dir)
                logger.info("Applied %d migration file(s): %s", len(applied_migrations), applied_migrations)

            summary_payload: dict[str, object] = {
                "status": "ok",
                "command": args.command,
                "migrations": applied_migrations,
            }

            if args.command in ("run", "load"):
                assert dataset is not None
                summary = load_dataset(
                    conn,
                    dataset,
                    as_of_date=config.as_of_date,
                    data_source=config.data_source,
                )
                summary_payload.update(
                    {
                        "run_id": str(summary.run_id),
                        "as_of_date": summary.as_of_date.isoformat(),
                        "data_through_date": summary.data_through_date.isoformat(),
                        "data_source": summary.data_source,
                        "corrections_applied": summary.corrections_applied,
                        "corrections_summary": summary.corrections_summary,
                        "row_counts": summary.row_counts,
                    }
                )

        print(json.dumps(summary_payload))
        return 0

    except Exception as exc:  # noqa: BLE001
        logger.exception("Playmaker ETL failed: %s", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
