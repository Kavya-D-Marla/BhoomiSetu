"""Notification eligibility, draft, approval, audit, and delivery orchestration."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from ..schemas.notification_schema import (
    EligibleContactMethod,
    EligibleLandowner,
    NotificationDraft,
    NotificationHistoryItem,
)
from .analysis_service import DelayAnalysisService
from .notification_providers import (
    ExplicitDemoProvider,
    HTTPGatewaySMSProvider,
    NotificationProvider,
    ProviderError,
    SMTPEmailProvider,
    normalize_email,
    normalize_phone,
)

TEMPLATE_VERSION = "landowner-acquisition-notice-v1"


class NotificationError(ValueError):
    pass


class NotificationStore:
    """Process-local repository; interface is intended for DB replacement."""

    def __init__(self) -> None:
        self.drafts: dict[str, NotificationDraft] = {}
        self.idempotency: dict[str, str] = {}
        self.audit: list[NotificationHistoryItem] = []
        self._send_locks: dict[str, asyncio.Lock] = {}

    def add(self, draft: NotificationDraft) -> None:
        self.drafts[draft.notification_id] = draft
        self._snapshot(draft)

    def get(self, notification_id: str) -> NotificationDraft | None:
        return self.drafts.get(notification_id)

    def update(self, draft: NotificationDraft) -> None:
        self.drafts[draft.notification_id] = draft
        self._snapshot(draft)

    def list_project(self, project_id: str) -> list[NotificationHistoryItem]:
        return [item for item in self.audit if item.project_id == project_id]

    def clear(self) -> None:
        self.drafts.clear()
        self.idempotency.clear()
        self.audit.clear()
        self._send_locks.clear()

    def find_matching(self, parcel_id: str, template: str, reasons: list[str], submitted: bool) -> list[NotificationDraft]:
        return [
            draft for draft in self.drafts.values()
            if draft.parcel_id == parcel_id
            and draft.message_template_version == template
            and draft.reasons == reasons
            and (draft.submission_timestamp is not None) == submitted
        ]

    def get_idempotency(self, key: str) -> NotificationDraft | None:
        notification_id = self.idempotency.get(key)
        return self.get(notification_id) if notification_id else None

    def set_idempotency(self, notification_id: str, key: str) -> None:
        self.idempotency[key] = notification_id

    def _snapshot(self, draft: NotificationDraft) -> None:
        self.audit.append(NotificationHistoryItem(
            notification_id=draft.notification_id,
            project_id=draft.project_id,
            parcel_id=draft.parcel_id,
            landowner_id=draft.landowner_id,
            channel=draft.channel,
            message_template_version=draft.message_template_version,
            approval_status=draft.approval_status,
            approved_by_officer_id=draft.approved_by_officer_id,
            approved_at=draft.approved_at,
            submission_timestamp=draft.submission_timestamp,
            provider_reference_id=draft.provider_reference_id,
            delivery_status=draft.delivery_status,
            failure_reason=draft.failure_reason,
            simulated=draft.simulated,
            created_at=draft.created_at,
        ))


class NotificationService:
    def __init__(
        self,
        dataset_store,
        notification_store: NotificationStore | None = None,
        email_provider: NotificationProvider | None = None,
        sms_provider: NotificationProvider | None = None,
        environ=None,
    ) -> None:
        self.dataset_store = dataset_store
        self.store = notification_store or NotificationStore()
        self.env = environ if environ is not None else os.environ
        self.analysis = DelayAnalysisService()
        self.email_provider = email_provider or SMTPEmailProvider(self.env)
        self.sms_provider = sms_provider or HTTPGatewaySMSProvider(self.env)

    def _dataset(self) -> dict[str, Any]:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise NotificationError("No dataset has been uploaded yet.")
        return self.dataset_store.data

    @staticmethod
    def _mask_contact(value: str | None, channel: str) -> str | None:
        if not value:
            return None
        if channel == "email":
            local, _, domain = value.partition("@")
            return f"{local[:1]}***@{domain}" if domain else "***"
        digits = "".join(char for char in value if char.isdigit())
        return f"***{digits[-4:]}" if digits else "***"

    def eligible_for_project(self, project_id: str) -> tuple[list[EligibleLandowner], list[dict[str, str]]]:
        result = self._dataset()
        if project_id not in result.get("projects", {}):
            raise NotificationError(f"Project '{project_id}' was not found.")
        eligible: list[EligibleLandowner] = []
        excluded: list[dict[str, str]] = []
        for parcel_id, parcel in result.get("parcels", {}).items():
            if parcel.get("project_id") != project_id:
                continue
            reasons = sorted({str(reason).strip() for reason in parcel.get("reasons", []) if str(reason).strip()})
            if not parcel.get("is_delayed") or not reasons:
                excluded.append({"parcel_id": parcel_id, "reason": "No actionable ML-provided delay reason."})
                continue
            seen_landowners: set[str] = set()
            for record in parcel.get("records", []):
                landowner_id = record.get("landowner_id")
                if not landowner_id or landowner_id in seen_landowners:
                    continue
                seen_landowners.add(landowner_id)
                email = normalize_email(record.get("email"))
                phone = normalize_phone(record.get("phone_number"))
                eligible.append(EligibleLandowner(
                    landowner_id=landowner_id,
                    landowner_name=record.get("landowner_name"),
                    parcel_id=parcel_id,
                    project_id=project_id,
                    reasons=reasons,
                    contact_methods=[
                        EligibleContactMethod(
                            channel="email",
                            available=email is not None,
                            contact_preview=self._mask_contact(email, "email"),
                            validation_message=None if email else "Missing or invalid email address.",
                        ),
                        EligibleContactMethod(
                            channel="sms",
                            available=phone is not None,
                            contact_preview=self._mask_contact(phone, "sms"),
                            validation_message=None if phone else "Missing or invalid phone number.",
                        ),
                    ],
                ))
        return eligible, excluded

    def _message(self, record: dict[str, Any], reasons: list[str], actions: list[str]) -> str:
        name = record.get("landowner_name") or "Landowner"
        reason_text = "; ".join(reasons)
        action_text = " ".join(actions) if actions else "Please contact the acquisition office to discuss the next steps."
        contact_route = self.env.get("NOTIFICATION_CONTACT_ROUTE", "your local land acquisition office").strip()
        return (
            f"Dear {name}, we are contacting you about parcel {record['parcel_id']} "
            f"in project {record['project_id']}. The acquisition dataset identifies "
            f"the following issue(s) for review: {reason_text}. "
            f"A possible next step is: {action_text} "
            f"This message is for information and review; it does not make a legal or compensation determination. "
            f"For assistance, please contact {contact_route}."
        )

    def create_drafts(self, parcel_id: str, channels: list[str], new_communication: bool = False) -> tuple[list[NotificationDraft], list[dict[str, str]]]:
        result = self._dataset()
        parcel = result.get("parcels", {}).get(parcel_id)
        if parcel is None:
            raise NotificationError(f"Parcel '{parcel_id}' was not found.")
        reasons = sorted({str(reason).strip() for reason in parcel.get("reasons", []) if str(reason).strip()})
        if not parcel.get("is_delayed") or not reasons:
            return [], [{"reason": "No actionable ML-provided delay reason; no drafts created."}]

        analysis = self.analysis.analyze_parcel(parcel)
        actions = [item.action for item in analysis.recommendations]
        if not new_communication:
            existing = self.store.find_matching(parcel_id, TEMPLATE_VERSION, reasons, submitted=False)
            if existing:
                return existing, [{"reason": "Existing unsubmitted drafts returned; use new_communication=true to initiate a new communication."}]
            if self.store.find_matching(parcel_id, TEMPLATE_VERSION, reasons, submitted=True):
                return [], [{"reason": "This issue was already submitted; use new_communication=true to initiate a new communication."}]
        seen: set[str] = set()
        drafts: list[NotificationDraft] = []
        skipped: list[dict[str, str]] = []
        now = datetime.now(timezone.utc)
        for record in parcel.get("records", []):
            landowner_id = record.get("landowner_id")
            if not landowner_id or landowner_id in seen:
                continue
            seen.add(landowner_id)
            for channel in dict.fromkeys(channels):
                recipient = normalize_email(record.get("email")) if channel == "email" else normalize_phone(record.get("phone_number"))
                if recipient is None:
                    skipped.append({
                        "landowner_id": landowner_id,
                        "channel": channel,
                        "reason": f"Missing or invalid {channel} contact; draft not created.",
                    })
                    continue
                message = self._message(record, reasons, actions)
                draft = NotificationDraft(
                    notification_id=str(uuid4()),
                    project_id=record["project_id"],
                    parcel_id=parcel_id,
                    landowner_id=landowner_id,
                    landowner_name=record.get("landowner_name"),
                    channel=channel,
                    recipient=recipient,
                    subject=f"Land acquisition update for parcel {parcel_id}" if channel == "email" else None,
                    message=message,
                    reasons=reasons,
                    recommendation_actions=actions,
                    message_template_version=TEMPLATE_VERSION,
                    created_at=now,
                    updated_at=now,
                )
                self.store.add(draft)
                drafts.append(draft)
        return drafts, skipped

    def get_draft(self, notification_id: str) -> NotificationDraft | None:
        return self.store.get(notification_id)

    def update_draft(self, notification_id: str, subject: str | None, message: str) -> NotificationDraft:
        draft = self.store.get(notification_id)
        if draft is None:
            raise NotificationError("Notification draft was not found.")
        if draft.submission_timestamp is not None:
            raise NotificationError("A submitted notification cannot be edited.")
        draft.subject = subject if draft.channel == "email" else None
        draft.message = message
        # Any content edit invalidates prior approval.
        draft.approval_status = "draft"
        draft.approved_by_officer_id = None
        draft.approved_at = None
        draft.updated_at = datetime.now(timezone.utc)
        self.store.update(draft)
        return draft

    def approve(self, notification_id: str, officer_id: str) -> NotificationDraft:
        draft = self.store.get(notification_id)
        if draft is None:
            raise NotificationError("Notification draft was not found.")
        if draft.submission_timestamp is not None:
            raise NotificationError("A submitted notification cannot be re-approved.")
        draft.approval_status = "approved"
        draft.approved_by_officer_id = officer_id
        draft.approved_at = datetime.now(timezone.utc)
        draft.updated_at = draft.approved_at
        self.store.update(draft)
        if hasattr(self.store, "record_approval"):
            self.store.record_approval(draft.notification_id, officer_id, draft.approved_at)
        return draft

    async def send(
        self,
        notification_id: str,
        idempotency_key: str,
        demo_simulation: bool = False,
    ) -> NotificationDraft:
        lock = self.store._send_locks.setdefault(notification_id, asyncio.Lock())
        async with lock:
            return await self._send_locked(notification_id, idempotency_key, demo_simulation)

    async def _send_locked(
        self,
        notification_id: str,
        idempotency_key: str,
        demo_simulation: bool,
    ) -> NotificationDraft:
        draft = self.store.get(notification_id)
        if draft is None:
            raise NotificationError("Notification draft was not found.")
        if draft.approval_status != "approved" or not draft.approved_by_officer_id:
            raise NotificationError("Explicit authenticated officer approval is required before sending.")
        existing = self.store.get_idempotency(idempotency_key)
        if existing is not None and existing.notification_id != notification_id:
            raise NotificationError("Idempotency-Key is already associated with another notification.")
        if existing is not None:
            return existing
        if draft.submission_timestamp is not None:
            raise NotificationError("This approved notification has already been submitted; create a new draft for a new communication.")

        mode = self.env.get("NOTIFICATION_MODE", "disabled").strip().lower()
        if demo_simulation:
            if mode != "demo":
                raise NotificationError("Simulated sending is allowed only when NOTIFICATION_MODE=demo.")
            provider: NotificationProvider = ExplicitDemoProvider(draft.channel)
        else:
            if mode != "live":
                raise NotificationError("Live notification delivery is disabled. Configure NOTIFICATION_MODE=live and provider credentials.")
            provider = self.email_provider if draft.channel == "email" else self.sms_provider
            configured = getattr(provider, "is_configured", lambda: True)()
            if not configured:
                raise NotificationError(f"The {draft.channel} provider is not fully configured.")

        try:
            response = await provider.send(draft.recipient, draft.subject, draft.message)
            status = response.get("delivery_status", "unknown")
            draft.delivery_status = status if status in {"submitted", "sent", "delivered", "failed", "unknown"} else "unknown"
            draft.provider_reference_id = response.get("provider_reference_id")
            draft.simulated = bool(response.get("simulated", False))
            draft.failure_reason = None
        except Exception as exc:
            draft.delivery_status = "failed"
            draft.failure_reason = str(exc)[:500]
            draft.simulated = bool(demo_simulation)
        draft.submission_timestamp = datetime.now(timezone.utc)
        draft.updated_at = draft.submission_timestamp
        self.store.set_idempotency(notification_id, idempotency_key)
        self.store.update(draft)
        if hasattr(self.store, "record_delivery_event"):
            self.store.record_delivery_event(draft.notification_id, draft.provider_reference_id, draft.delivery_status, draft.failure_reason)
        return draft

    def history(self, project_id: str) -> list[NotificationHistoryItem]:
        return self.store.list_project(project_id)

    def verify_webhook(self, raw_body: bytes, signature: str | None) -> bool:
        secret = self.env.get("SMS_WEBHOOK_SECRET", "")
        if not secret or not signature:
            return False
        expected = hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
        supplied = signature.removeprefix("sha256=").strip()
        return secrets.compare_digest(expected, supplied)

    def apply_webhook(
        self,
        notification_id: str,
        provider_reference_id: str | None,
        delivery_status: str,
        failure_reason: str | None,
    ) -> NotificationDraft:
        draft = self.store.get(notification_id)
        if draft is None:
            raise NotificationError("Notification was not found.")
        if draft.simulated:
            raise NotificationError("Provider webhook updates are not accepted for simulated notifications.")
        if delivery_status not in {"submitted", "sent", "delivered", "failed", "unknown"}:
            raise NotificationError("Unsupported provider delivery status.")
        # Do not regress delivered state; provider reports are append-only facts.
        if draft.delivery_status != "delivered":
            draft.delivery_status = delivery_status
        draft.provider_reference_id = provider_reference_id or draft.provider_reference_id
        draft.failure_reason = failure_reason[:500] if failure_reason else None
        draft.updated_at = datetime.now(timezone.utc)
        self.store.update(draft)
        if hasattr(self.store, "record_delivery_event"):
            self.store.record_delivery_event(draft.notification_id, draft.provider_reference_id, draft.delivery_status, draft.failure_reason)
        return draft
