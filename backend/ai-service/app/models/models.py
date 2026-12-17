"""Normalized PostgreSQL models for Phases 1–6 state."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint, JSON
from sqlalchemy.orm import Mapped, mapped_column

from ..database.session import Base


class DatasetModel(Base):
    __tablename__ = "datasets"
    id: Mapped[int] = mapped_column(primary_key=True)
    source_filename: Mapped[str] = mapped_column(String(255))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    upload_status: Mapped[str] = mapped_column(String(30), default="success")
    upload_errors: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    upload_warnings: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    stats: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    column_validation: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)


class ProjectModel(Base):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_id: Mapped[int] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint("dataset_id", "project_id", name="uq_project_dataset_id"),)


class ParcelModel(Base):
    __tablename__ = "parcels"
    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_id: Mapped[int] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[str] = mapped_column(String(255), index=True)
    parcel_id: Mapped[str] = mapped_column(String(255))
    is_delayed: Mapped[bool] = mapped_column(Boolean, default=False)
    delay_days: Mapped[float | None] = mapped_column(Float, nullable=True)
    delay_values: Mapped[list[float]] = mapped_column(JSON, default=list)
    reasons: Mapped[list[str]] = mapped_column(JSON, default=list)
    inconsistent: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (UniqueConstraint("dataset_id", "parcel_id", name="uq_parcel_dataset_id"), Index("ix_parcel_project", "project_id"))


class LandownerModel(Base):
    __tablename__ = "landowners"
    id: Mapped[int] = mapped_column(primary_key=True)
    dataset_id: Mapped[int] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    landowner_id: Mapped[str] = mapped_column(String(255))
    landowner_name: Mapped[str | None] = mapped_column(String(500), nullable=True)
    phone_number: Mapped[str | None] = mapped_column(String(80), nullable=True)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    __table_args__ = (UniqueConstraint("dataset_id", "landowner_id", name="uq_landowner_dataset_id"),)


class ParcelLandownerModel(Base):
    __tablename__ = "parcel_landowners"
    id: Mapped[int] = mapped_column(primary_key=True)
    parcel_id_fk: Mapped[int] = mapped_column(ForeignKey("parcels.id", ondelete="CASCADE"), index=True)
    landowner_id_fk: Mapped[int] = mapped_column(ForeignKey("landowners.id", ondelete="CASCADE"), index=True)
    owner_sequence_in_parcel: Mapped[str | None] = mapped_column(String(100), nullable=True)
    __table_args__ = (UniqueConstraint("parcel_id_fk", "landowner_id_fk", name="uq_parcel_landowner"),)


class SchedulingActivityModel(Base):
    __tablename__ = "scheduling_activities"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[str] = mapped_column(String(255), index=True)
    activity_id: Mapped[str] = mapped_column(String(255))
    parcel_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    activity_name: Mapped[str] = mapped_column(String(500))
    duration_days: Mapped[float] = mapped_column(Float)
    duration_source: Mapped[str] = mapped_column(String(50))
    ml_predicted_delay_days: Mapped[float | None] = mapped_column(Float, nullable=True)
    depends_on: Mapped[list[str]] = mapped_column(JSON, default=list)
    scheduling_warnings: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    __table_args__ = (UniqueConstraint("project_id", "activity_id", name="uq_schedule_activity"),)


class ActivityDependencyModel(Base):
    __tablename__ = "activity_dependencies"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[str] = mapped_column(String(255), index=True)
    activity_id: Mapped[str] = mapped_column(String(255))
    predecessor_activity_id: Mapped[str] = mapped_column(String(255))
    __table_args__ = (UniqueConstraint("project_id", "activity_id", "predecessor_activity_id", name="uq_activity_dependency"),)


class SchedulingResultModel(Base):
    __tablename__ = "scheduling_results"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[str] = mapped_column(String(255), unique=True)
    calculated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    result: Mapped[dict[str, Any]] = mapped_column(JSON)


class ConversationModel(Base):
    __tablename__ = "conversations"
    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id: Mapped[str] = mapped_column(String(36), unique=True)
    title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ConversationMessageModel(Base):
    __tablename__ = "conversation_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id_fk: Mapped[int] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    user_question: Mapped[str] = mapped_column(Text)
    assistant_response: Mapped[str] = mapped_column(Text)
    detected_intent: Mapped[str] = mapped_column(String(80))
    referenced_projects: Mapped[list[str]] = mapped_column(JSON, default=list)
    referenced_parcels: Mapped[list[str]] = mapped_column(JSON, default=list)
    supporting_data: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    response_source: Mapped[str] = mapped_column(String(40))
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class NotificationModel(Base):
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    notification_id: Mapped[str] = mapped_column(String(36), unique=True)
    project_id: Mapped[str] = mapped_column(String(255), index=True)
    parcel_id: Mapped[str] = mapped_column(String(255), index=True)
    landowner_id: Mapped[str] = mapped_column(String(255), index=True)
    channel: Mapped[str] = mapped_column(String(20))
    recipient: Mapped[str] = mapped_column(String(320))
    subject: Mapped[str | None] = mapped_column(String(200), nullable=True)
    message: Mapped[str] = mapped_column(Text)
    reasons: Mapped[list[str]] = mapped_column(JSON, default=list)
    recommendation_actions: Mapped[list[str]] = mapped_column(JSON, default=list)
    message_template_version: Mapped[str] = mapped_column(String(100))
    approval_status: Mapped[str] = mapped_column(String(30), default="draft")
    approved_by_officer_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    delivery_status: Mapped[str] = mapped_column(String(30), default="pending")
    provider_reference_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    submission_timestamp: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    failure_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(255), unique=True, nullable=True)
    simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class NotificationApprovalModel(Base):
    __tablename__ = "notification_approvals"
    id: Mapped[int] = mapped_column(primary_key=True)
    notification_id_fk: Mapped[int] = mapped_column(ForeignKey("notifications.id", ondelete="CASCADE"), index=True)
    officer_id: Mapped[str] = mapped_column(String(255))
    approved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class NotificationDeliveryEventModel(Base):
    __tablename__ = "notification_delivery_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    notification_id_fk: Mapped[int] = mapped_column(ForeignKey("notifications.id", ondelete="CASCADE"), index=True)
    provider_reference_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    delivery_status: Mapped[str] = mapped_column(String(30))
    failure_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
