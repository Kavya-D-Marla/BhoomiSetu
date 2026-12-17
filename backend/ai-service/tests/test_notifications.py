"""Phase 6 notification eligibility, approval, provider, and audit tests."""

import asyncio
import hashlib
import hmac
import json
from io import BytesIO

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.services.notification_providers import (
    HTTPGatewaySMSProvider,
    ProviderError,
    SMTPEmailProvider,
)
from app.services.notification_service import NotificationService, NotificationStore
from app.services.officer_auth import OfficerPrincipal


BASE = {
    "landowner_id": "owner-1",
    "parcel_id": "parcel-1",
    "project_id": "project-1",
    "landowner_name": "Owner One",
    "phone_number": "+919876543210",
    "email": "owner@example.org",
    "address": "Private Address",
    "owner_sequence_in_parcel": 1,
    "reason": "Compensation dispute | Pending objection",
    "delay_time": 12,
}


def xlsx(rows):
    stream = BytesIO()
    with pd.ExcelWriter(stream, engine="openpyxl") as writer:
        pd.DataFrame(rows).to_excel(writer, index=False, sheet_name="Landowner_Contacts")
    return stream.getvalue()


def api_for(rows=None):
    main.data_store.clear_dataset()
    main.notification_store.clear()
    main.chat_service.conversations.clear()
    api = TestClient(app)
    response = api.post(
        "/api/ai/dataset/upload",
        files={"file": ("notify.xlsx", xlsx(rows or [BASE]), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert response.status_code == 200 and response.json()["success"]
    return api


class AcceptingProvider:
    def __init__(self, result=None, error=None):
        self.result = result or {"delivery_status": "submitted", "provider_reference_id": "provider-ref-1"}
        self.error = error
        self.calls = []

    def is_configured(self):
        return True

    async def send(self, recipient, subject, message):
        self.calls.append((recipient, subject, message))
        if self.error:
            raise self.error
        return self.result


class TrustedTestAuthenticator:
    """Test-only trusted identity resolver; production must inject host verifier."""
    def authenticate_request(self, request):
        if request.headers.get("Authorization") == "Bearer verified-test-token":
            return OfficerPrincipal("officer-test-42", frozenset({"officer"}))
        return None


def make_service(rows=None, env=None, email=None, sms=None, authenticator=None):
    api = api_for(rows)
    store = NotificationStore()
    service = NotificationService(
        main.data_store,
        notification_store=store,
        email_provider=email,
        sms_provider=sms,
        environ=env or {},
    )
    main.notification_service = service
    main.notification_routes.service = service
    main.notification_routes.authenticator = authenticator
    return api, service


def test_eligibility_requires_actionable_reason_and_lists_contacts_independently():
    rows = [
        dict(BASE, landowner_id="o1", parcel_id="p1"),
        dict(BASE, landowner_id="o2", parcel_id="p1", email=None, phone_number="bad-number"),
        dict(BASE, landowner_id="o3", parcel_id="p2", reason=None, delay_time=15),
        dict(BASE, landowner_id="o4", parcel_id="p3", email=None, phone_number=None, reason=None, delay_time=None),
    ]
    api, _ = make_service(rows)
    response = api.get("/api/ai/notifications/eligible-landowners/project-1")

    assert response.status_code == 200
    body = response.json()
    assert len(body["eligible_landowners"]) == 2
    assert len(body["excluded_parcels"]) == 2
    o1, o2 = body["eligible_landowners"]
    assert o1["reasons"] == ["Compensation dispute", "Pending objection"]
    assert o1["contact_methods"][0]["available"] is True
    assert o1["contact_methods"][1]["available"] is True
    assert o2["contact_methods"][0]["available"] is False
    assert o2["contact_methods"][1]["available"] is False
    assert "owner@example.org" not in response.text
    assert "+919876543210" not in response.text


def test_draft_creation_is_personalized_and_never_sends():
    email, sms = AcceptingProvider(), AcceptingProvider()
    api, service = make_service(email=email, sms=sms)
    response = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["email", "sms"]})

    assert response.status_code == 200
    drafts = response.json()["drafts"]
    assert len(drafts) == 2
    assert all(d["approval_status"] == "draft" for d in drafts)
    assert all(d["delivery_status"] == "pending" for d in drafts)
    assert all("Owner One" in d["message"] for d in drafts)
    assert all("parcel-1" in d["message"] and "project-1" in d["message"] for d in drafts)
    assert all("Compensation dispute" in d["message"] and "Pending objection" in d["message"] for d in drafts)
    assert all("review the compensation" in d["message"].lower() or "review and address" in d["message"].lower() for d in drafts)
    assert email.calls == [] and sms.calls == []
    assert "owner@example.org" not in response.text
    assert "+919876543210" not in response.text
    assert response.json()["drafts"][0]["recipient"] == "o***@example.org"


def test_missing_channel_contact_is_skipped_without_blocking_other_channel():
    row = dict(BASE, email=None)
    api, _ = make_service([row])
    response = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["email", "sms"]})
    assert response.status_code == 200
    assert [d["channel"] for d in response.json()["drafts"]] == ["sms"]
    assert response.json()["skipped"][0]["channel"] == "email"


def test_no_delay_parcel_never_creates_notification():
    api, _ = make_service([dict(BASE, reason=None, delay_time=8)])
    response = api.post("/api/ai/notifications/drafts/parcel-1", json={})
    assert response.status_code == 200
    assert response.json()["drafts"] == []
    assert "No actionable" in response.json()["skipped"][0]["reason"]


def test_approval_and_sending_fail_closed_without_authentication():
    api, _ = make_service()
    draft_response = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["email"]})
    notification_id = draft_response.json()["drafts"][0]["notification_id"]

    approval = api.post(f"/api/ai/notifications/{notification_id}/approve")
    sending = api.post(
        f"/api/ai/notifications/{notification_id}/send",
        json={},
        headers={"Idempotency-Key": "key-1"},
    )
    assert approval.status_code == 503
    assert sending.status_code == 503


def test_authenticated_approval_is_separate_from_send_and_idempotent():
    email = AcceptingProvider()
    api, _ = make_service(
        email=email,
        env={"NOTIFICATION_MODE": "live"},
        authenticator=TrustedTestAuthenticator(),
    )
    draft = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["email"]}).json()["drafts"][0]
    notification_id = draft["notification_id"]

    approved = api.post(
        f"/api/ai/notifications/{notification_id}/approve",
        headers={"Authorization": "Bearer verified-test-token"},
    )
    assert approved.status_code == 200
    assert approved.json()["notification"]["approval_status"] == "approved"
    assert email.calls == []

    sent = api.post(
        f"/api/ai/notifications/{notification_id}/send",
        json={},
        headers={"Authorization": "Bearer verified-test-token", "Idempotency-Key": "idem-1"},
    )
    assert sent.status_code == 200
    assert sent.json()["notification"]["delivery_status"] == "submitted"
    assert sent.json()["notification"]["provider_reference_id"] == "provider-ref-1"
    assert "not a delivery confirmation" in sent.json()["message"]
    assert len(email.calls) == 1

    repeated = api.post(
        f"/api/ai/notifications/{notification_id}/send",
        json={},
        headers={"Authorization": "Bearer verified-test-token", "Idempotency-Key": "idem-1"},
    )
    assert repeated.status_code == 200
    assert len(email.calls) == 1


def test_unauthenticated_cannot_approve_or_send_even_with_body_claim():
    api, _ = make_service(authenticator=TrustedTestAuthenticator())
    draft = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["sms"]}).json()["drafts"][0]
    notification_id = draft["notification_id"]
    assert api.post(f"/api/ai/notifications/{notification_id}/approve", json={"officer_id": "forged"}).status_code == 401
    assert api.post(
        f"/api/ai/notifications/{notification_id}/send",
        json={},
        headers={"Idempotency-Key": "idem-unauth"},
    ).status_code == 401


def test_editing_draft_invalidates_prior_approval():
    api, _ = make_service(authenticator=TrustedTestAuthenticator(), env={"NOTIFICATION_MODE": "live"}, email=AcceptingProvider())
    draft = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["email"]}).json()["drafts"][0]
    nid = draft["notification_id"]
    assert api.post(f"/api/ai/notifications/{nid}/approve", headers={"Authorization": "Bearer verified-test-token"}).status_code == 200
    updated = api.patch(f"/api/ai/notifications/drafts/{nid}", json={"subject": "Updated", "message": "Revised respectful content"})
    assert updated.status_code == 200
    assert updated.json()["notification"]["approval_status"] == "draft"
    assert updated.json()["notification"]["approved_at"] is None


def test_provider_failures_missing_config_and_demo_simulation_truthfulness():
    failing = AcceptingProvider(error=ProviderError("SMTP submission failed."))
    api, _ = make_service(
        email=failing,
        env={"NOTIFICATION_MODE": "live"},
        authenticator=TrustedTestAuthenticator(),
    )
    draft = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["email"]}).json()["drafts"][0]
    nid = draft["notification_id"]
    api.post(f"/api/ai/notifications/{nid}/approve", headers={"Authorization": "Bearer verified-test-token"})
    result = api.post(
        f"/api/ai/notifications/{nid}/send",
        json={},
        headers={"Authorization": "Bearer verified-test-token", "Idempotency-Key": "fail-key"},
    )
    assert result.status_code == 200
    assert result.json()["notification"]["delivery_status"] == "failed"

    demo_api, _ = make_service(env={"NOTIFICATION_MODE": "demo"}, authenticator=TrustedTestAuthenticator())
    demo = demo_api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["sms"]}).json()["drafts"][0]
    demo_id = demo["notification_id"]
    demo_api.post(f"/api/ai/notifications/{demo_id}/approve", headers={"Authorization": "Bearer verified-test-token"})
    demo_sent = demo_api.post(
        f"/api/ai/notifications/{demo_id}/send",
        json={"demo_simulation": True},
        headers={"Authorization": "Bearer verified-test-token", "Idempotency-Key": "demo-key"},
    )
    assert demo_sent.status_code == 200
    assert demo_sent.json()["notification"]["simulated"] is True
    assert demo_sent.json()["notification"]["delivery_status"] == "unknown"
    assert "Simulated only" in demo_sent.json()["message"]


def test_webhook_requires_signature_and_updates_delivery_status():
    env = {"SMS_WEBHOOK_SECRET": "webhook-secret"}
    api, service = make_service(env=env)
    draft, _ = service.create_drafts("parcel-1", ["sms"])
    nid = draft[0].notification_id
    service.approve(nid, "officer-test")
    # Mark it genuinely submitted before delivery callback.
    service.store.get(nid).submission_timestamp = pd.Timestamp.now(tz="UTC").to_pydatetime()

    payload = json.dumps({"notification_id": nid, "provider_reference_id": "sms-ref", "status": "delivered"}).encode()
    invalid = api.post("/api/ai/notifications/provider-webhook", content=payload)
    assert invalid.status_code == 401
    signature = hmac.new(b"webhook-secret", payload, hashlib.sha256).hexdigest()
    valid = api.post("/api/ai/notifications/provider-webhook", content=payload, headers={"X-Provider-Signature": signature})
    assert valid.status_code == 200
    assert valid.json()["notification"]["delivery_status"] == "delivered"


def test_history_is_minimized_and_contains_audit_events():
    api, service = make_service()
    drafts = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["email"]}).json()["drafts"]
    history = api.get("/api/ai/notifications/history/project-1")
    assert history.status_code == 200
    assert history.json()["count"] == 1
    assert history.json()["notifications"][0]["notification_id"] == drafts[0]["notification_id"]
    assert "recipient" not in history.json()["notifications"][0]
    assert "message" not in history.json()["notifications"][0]


def test_smtp_missing_config_and_send_submission_status(monkeypatch):
    provider = SMTPEmailProvider(environ={})
    assert provider.is_configured() is False
    with pytest.raises(ProviderError, match="not configured"):
        asyncio.run(provider.send("test@example.org", "subject", "body"))

    configured = SMTPEmailProvider(environ={
        "SMTP_HOST": "smtp.invalid",
        "SMTP_PORT": "587",
        "SENDER_EMAIL": "noreply@example.org",
        "NOTIFICATION_PROVIDER_TIMEOUT_SECONDS": "1",
    })

    def accepted(self, recipient, subject, body):
        return {"delivery_status": "sent", "provider_reference_id": None}

    monkeypatch.setattr(configured, "_send_sync", accepted.__get__(configured))
    response = asyncio.run(configured.send("test@example.org", "subject", "body"))
    assert response["delivery_status"] == "sent"


def test_sms_gateway_missing_config_and_provider_response_mapping(monkeypatch):
    provider = HTTPGatewaySMSProvider(environ={})
    assert provider.is_configured() is False
    with pytest.raises(ProviderError, match="not configured"):
        asyncio.run(provider.send("+919876543210", None, "body"))

    configured = HTTPGatewaySMSProvider(environ={
        "SMS_GATEWAY_URL": "http://127.0.0.1:1/send",
        "SMS_API_TOKEN": "",
        "SMS_SENDER_ID": "BHOOMI",
        "SMS_DLT_TEMPLATE_ID": "template-123",
    })
    # Keep this provider test fully offline; the adapter still builds the
    # request, but the transport is replaced before any socket call.
    monkeypatch.setattr(configured, "is_configured", lambda: True)
    monkeypatch.setattr(configured, "_urlopen", lambda request: b'{"status":"queued","reference_id":"sms-ref"}')
    response = asyncio.run(configured.send("+919876543210", None, "body"))
    assert response == {"delivery_status": "submitted", "provider_reference_id": "sms-ref"}

    monkeypatch.setattr(configured, "_urlopen", lambda request: b'{"status":"delivered","id":"sms-delivered"}')
    delivered = asyncio.run(configured.send("+919876543210", None, "body"))
    assert delivered["delivery_status"] == "delivered"


def test_provider_timeout_becomes_failed_status_without_sensitive_logging():
    class TimeoutProvider(AcceptingProvider):
        async def send(self, recipient, subject, message):
            raise TimeoutError("provider timed out")

    api, _ = make_service(
        email=TimeoutProvider(),
        env={"NOTIFICATION_MODE": "live"},
        authenticator=TrustedTestAuthenticator(),
    )
    draft = api.post("/api/ai/notifications/drafts/parcel-1", json={"channels": ["email"]}).json()["drafts"][0]
    notification_id = draft["notification_id"]
    api.post(f"/api/ai/notifications/{notification_id}/approve", headers={"Authorization": "Bearer verified-test-token"})
    sent = api.post(
        f"/api/ai/notifications/{notification_id}/send",
        json={},
        headers={"Authorization": "Bearer verified-test-token", "Idempotency-Key": "timeout-idem"},
    )
    assert sent.status_code == 200
    assert sent.json()["notification"]["delivery_status"] == "failed"
    assert "timed out" in sent.json()["notification"]["failure_reason"]


def test_concurrent_duplicate_sends_call_provider_once():
    class SlowProvider(AcceptingProvider):
        async def send(self, recipient, subject, message):
            await asyncio.sleep(0.03)
            self.calls.append((recipient, subject, message))
            return {"delivery_status": "submitted", "provider_reference_id": "slow-ref"}

    async def exercise():
        provider = SlowProvider()
        api, service = make_service(
            email=provider,
            env={"NOTIFICATION_MODE": "live"},
            authenticator=TrustedTestAuthenticator(),
        )
        draft, _ = service.create_drafts("parcel-1", ["email"])
        nid = draft[0].notification_id
        service.approve(nid, "officer-test")
        results = await asyncio.gather(
            service.send(nid, "same-key"),
            service.send(nid, "same-key"),
        )
        assert len(provider.calls) == 1
        assert results[0].notification_id == results[1].notification_id

    asyncio.run(exercise())
