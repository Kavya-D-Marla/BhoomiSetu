"""Phase 7A database tests.

PostgreSQL-specific tests skip when DATABASE_URL is not configured or the
configured server is unreachable; they never claim SQLite proves PostgreSQL.
"""

import os
from datetime import datetime, timezone

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

from app.database.config import DatabaseSettings
from app.database.session import Base
from app.database.repositories import DatabaseConversationStore, DatabaseDatasetStore
from app.models import models  # noqa: F401


DATABASE_URL = os.getenv("TEST_DATABASE_URL") or os.getenv("DATABASE_URL")


def postgres_available() -> bool:
    if not DATABASE_URL:
        return False
    try:
        engine = create_engine(DATABASE_URL)
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


pytestmark = pytest.mark.skipif(
    not postgres_available(),
    reason="PostgreSQL TEST_DATABASE_URL/DATABASE_URL is not configured and reachable; PostgreSQL behavior is not substituted with SQLite.",
)


def test_database_connection_and_expected_tables():
    engine = create_engine(DATABASE_URL)
    Base.metadata.create_all(engine)
    tables = set(inspect(engine).get_table_names())
    assert {"datasets", "projects", "parcels", "landowners", "parcel_landowners", "scheduling_activities", "activity_dependencies", "scheduling_results", "conversations", "conversation_messages", "notifications", "notification_approvals", "notification_delivery_events"}.issubset(tables)


def test_conversation_persists_across_fresh_repository_instances():
    engine = create_engine(DATABASE_URL)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    first = DatabaseConversationStore(factory)
    conversation = first.create("Persistence test")
    second = DatabaseConversationStore(factory)
    assert second.get(conversation["conversation_id"])["title"] == "Persistence test"


def test_dataset_store_transaction_round_trip():
    engine = create_engine(DATABASE_URL)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    store = DatabaseDatasetStore.__new__(DatabaseDatasetStore)
    store.session_factory = factory
    store.data = None
    store.source_filename = None
    store.upload_errors = []
    store.upload_warnings = []
    store.upload_stats = None
    store.column_validation = None
    store.processed_at = None
    store.is_processed = False
    store.scheduling_dependencies = {}
    store.scheduling_results = {}
    store.notification_store = None
    result = {
        "status": "success",
        "records": [{"parcel_id": "p1", "landowner_id": "o1", "project_id": "pr1", "landowner_name": "Owner", "phone_number": None, "email": None, "address": None, "owner_sequence_in_parcel": "1", "reason": "Boundary", "delay_time": None}],
        "projects": {"pr1": {}},
        "parcels": {"p1": {"project_id": "pr1", "records": [], "landowner_ids": ["o1"], "is_delayed": True, "delay_days": None, "delay_values": set(), "reasons": {"Boundary"}, "inconsistent": False}},
        "landowners": {"o1": {"landowner_name": "Owner", "phone_number": None, "email": None, "address": None}},
        "stats": {"total_records": 1},
    }
    store.set_dataset(result, "db.xlsx", [], [], None, None)
    fresh = DatabaseDatasetStore(factory)
    assert fresh.is_processed is True
    assert fresh.data["parcels"]["p1"]["reasons"] == {"Boundary"}
    assert fresh.data["parcels"]["p1"]["delay_days"] is None
