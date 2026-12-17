"""Schemas for Phase 6 landowner notifications."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

NotificationChannel = Literal["email", "sms"]
DeliveryStatus = Literal["pending", "submitted", "sent", "delivered", "failed", "unknown"]
ApprovalStatus = Literal["draft", "approved"]


class DraftNotificationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channels: list[NotificationChannel] = Field(default_factory=lambda: ["email", "sms"])
    new_communication: bool = False

    @field_validator("channels")
    @classmethod
    def unique_channels(cls, channels: list[NotificationChannel]) -> list[NotificationChannel]:
        return list(dict.fromkeys(channels))


class UpdateDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    subject: str | None = Field(default=None, max_length=200)
    message: str = Field(min_length=1, max_length=5000)

    @field_validator("subject", "message")
    @classmethod
    def trim_text(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else value


class SendNotificationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    demo_simulation: bool = False


class EligibleContactMethod(BaseModel):
    channel: NotificationChannel
    available: bool
    contact_preview: str | None = None
    validation_message: str | None = None


class EligibleLandowner(BaseModel):
    landowner_id: str
    landowner_name: str | None = None
    parcel_id: str
    project_id: str
    reasons: list[str]
    contact_methods: list[EligibleContactMethod]


class EligibilityResponse(BaseModel):
    project_id: str
    eligible_landowners: list[EligibleLandowner] = Field(default_factory=list)
    excluded_parcels: list[dict[str, Any]] = Field(default_factory=list)
    generated_at: datetime


class NotificationDraft(BaseModel):
    notification_id: str
    project_id: str
    parcel_id: str
    landowner_id: str
    landowner_name: str | None = None
    channel: NotificationChannel
    recipient: str
    subject: str | None = None
    message: str
    reasons: list[str]
    recommendation_actions: list[str] = Field(default_factory=list)
    message_template_version: str
    approval_status: ApprovalStatus = "draft"
    approved_by_officer_id: str | None = None
    approved_at: datetime | None = None
    delivery_status: DeliveryStatus = "pending"
    provider_reference_id: str | None = None
    submission_timestamp: datetime | None = None
    failure_reason: str | None = None
    simulated: bool = False
    created_at: datetime
    updated_at: datetime


class DraftsResponse(BaseModel):
    project_id: str
    parcel_id: str
    drafts: list[NotificationDraft] = Field(default_factory=list)
    skipped: list[dict[str, Any]] = Field(default_factory=list)


class NotificationHistoryItem(BaseModel):
    notification_id: str
    project_id: str
    parcel_id: str
    landowner_id: str
    channel: NotificationChannel
    message_template_version: str
    approval_status: ApprovalStatus
    approved_by_officer_id: str | None = None
    approved_at: datetime | None = None
    submission_timestamp: datetime | None = None
    provider_reference_id: str | None = None
    delivery_status: DeliveryStatus
    failure_reason: str | None = None
    simulated: bool = False
    created_at: datetime


class NotificationActionResponse(BaseModel):
    success: bool
    notification: NotificationDraft | None = None
    message: str | None = None


class NotificationHistoryResponse(BaseModel):
    project_id: str
    notifications: list[NotificationHistoryItem] = Field(default_factory=list)
    count: int


class ProviderWebhookPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    notification_id: str
    provider_reference_id: str | None = None
    status: Literal["submitted", "sent", "delivered", "failed", "unknown"]
    failure_reason: str | None = Field(default=None, max_length=500)
