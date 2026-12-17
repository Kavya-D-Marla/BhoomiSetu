"""SQLAlchemy engine, declarative base, and session dependency."""

from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import DatabaseSettings


class Base(DeclarativeBase):
    pass


settings = DatabaseSettings.from_environment()
engine = create_engine(
    settings.url,
    echo=settings.echo,
    pool_pre_ping=settings.pool_pre_ping,
) if settings.url else None

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False) if engine else None


def get_db() -> Generator[Session, None, None]:
    if SessionLocal is None:
        raise RuntimeError("DATABASE_URL is not configured")
    session = SessionLocal()
    try:
        yield session
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def verify_database_connection() -> bool:
    if engine is None:
        return False
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return True
