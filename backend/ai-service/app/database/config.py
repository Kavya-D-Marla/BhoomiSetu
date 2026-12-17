"""Database configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class DatabaseSettings:
    url: str | None
    echo: bool = False
    pool_pre_ping: bool = True

    @classmethod
    def from_environment(cls) -> "DatabaseSettings":
        url = os.getenv("DATABASE_URL", "").strip() or None
        if url and url.startswith("postgresql://"):
            url = "postgresql+psycopg://" + url.removeprefix("postgresql://")
        if url and not url.startswith("postgresql+psycopg://"):
            raise ValueError("DATABASE_URL must use postgresql+psycopg://")
        return cls(
            url=url,
            echo=os.getenv("DATABASE_ECHO", "false").lower() in {"1", "true", "yes"},
        )
