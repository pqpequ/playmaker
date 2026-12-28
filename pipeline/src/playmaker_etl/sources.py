"""Pluggable source readers for local directories and Google Cloud Storage."""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path
from typing import Protocol

CORRECTION_FILENAME_RE = re.compile(r"^ticketing_restatement_(\d{4}-\d{2}-\d{2})\.csv$")


def parse_correction_date(relative_path: str) -> date:
    """Extract the YYYY-MM-DD target date from a restatement file path."""
    filename = relative_path.rsplit("/", 1)[-1]
    match = CORRECTION_FILENAME_RE.match(filename)
    if not match:
        raise ValueError(
            f"Correction filename does not match ticketing_restatement_YYYY-MM-DD.csv: {relative_path}"
        )
    return date.fromisoformat(match.group(1))


class SourceReader(Protocol):
    """Minimal source abstraction supporting local directories and GCS prefixes."""

    @property
    def description(self) -> str: ...

    def read_bytes(self, relative_path: str) -> bytes: ...

    def list_corrections(self) -> list[str]: ...


class LocalDirSource:
    """Read-only CSV source backed by a local filesystem directory."""

    def __init__(self, root_dir: str | Path) -> None:
        self._root = Path(root_dir)
        if not self._root.is_dir():
            raise FileNotFoundError(f"DATA_SOURCE directory does not exist: {self._root}")

    @property
    def description(self) -> str:
        return str(self._root)

    def read_bytes(self, relative_path: str) -> bytes:
        target = self._root / relative_path
        if not target.is_file():
            raise FileNotFoundError(f"Required source file not found: {target}")
        return target.read_bytes()

    def list_corrections(self) -> list[str]:
        corrections_dir = self._root / "corrections"
        if not corrections_dir.is_dir():
            return []
        matched: list[tuple[date, str]] = []
        for entry in corrections_dir.iterdir():
            if not entry.is_file():
                continue
            m = CORRECTION_FILENAME_RE.match(entry.name)
            if m:
                matched.append((date.fromisoformat(m.group(1)), f"corrections/{entry.name}"))
        matched.sort(key=lambda item: (item[0], item[1]))
        return [rel_path for _, rel_path in matched]


class GcsSource:
    """Read-only CSV source backed by a Google Cloud Storage bucket and optional prefix."""

    def __init__(self, bucket_name: str, prefix: str = "") -> None:
        from google.cloud import storage  # Lazy import so pure local tests need no GCP SDK

        self._bucket_name = bucket_name
        self._prefix = prefix.strip("/")
        self._client = storage.Client()
        self._bucket = self._client.bucket(bucket_name)

    @property
    def description(self) -> str:
        if self._prefix:
            return f"gs://{self._bucket_name}/{self._prefix}"
        return f"gs://{self._bucket_name}"

    def _blob_name(self, relative_path: str) -> str:
        clean_rel = relative_path.lstrip("/")
        return f"{self._prefix}/{clean_rel}" if self._prefix else clean_rel

    def read_bytes(self, relative_path: str) -> bytes:
        blob_name = self._blob_name(relative_path)
        blob = self._bucket.blob(blob_name)
        if not blob.exists():
            raise FileNotFoundError(f"GCS object not found: gs://{self._bucket_name}/{blob_name}")
        return blob.download_as_bytes()

    def list_corrections(self) -> list[str]:
        search_prefix = self._blob_name("corrections/")
        matched: list[tuple[date, str]] = []
        for blob in self._client.list_blobs(self._bucket_name, prefix=search_prefix):
            tail = blob.name[len(search_prefix) :]
            if "/" in tail or not tail:
                continue
            m = CORRECTION_FILENAME_RE.match(tail)
            if m:
                matched.append((date.fromisoformat(m.group(1)), f"corrections/{tail}"))
        matched.sort(key=lambda item: (item[0], item[1]))
        return [rel_path for _, rel_path in matched]


def open_source(data_source: str) -> SourceReader:
    """Open either a GcsSource (gs://bucket/prefix) or a LocalDirSource."""
    if data_source.startswith("gs://"):
        remainder = data_source[len("gs://") :].strip("/")
        if not remainder:
            raise ValueError(f"Invalid GCS DATA_SOURCE URI: {data_source}")
        parts = remainder.split("/", 1)
        bucket = parts[0]
        prefix = parts[1] if len(parts) > 1 else ""
        return GcsSource(bucket_name=bucket, prefix=prefix)
    return LocalDirSource(data_source)
