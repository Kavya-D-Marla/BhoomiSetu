"""Configurable real email/SMS delivery providers and explicit demo adapter."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import smtplib
import urllib.error
import urllib.request
from abc import ABC, abstractmethod
from email.message import EmailMessage
from typing import Any

logger = logging.getLogger(__name__)


class ProviderError(RuntimeError):
    """A provider submission failed or timed out."""


class NotificationProvider(ABC):
    channel: str

    @abstractmethod
    async def send(self, recipient: str, subject: str | None, message: str) -> dict[str, Any]:
        """Submit a message and return factual provider status metadata."""


class SMTPEmailProvider(NotificationProvider):
    channel = "email"

    def __init__(self, environ=None):
        env = os.environ if environ is None else environ
        self.host = env.get("SMTP_HOST", "").strip()
        self.port = int(env.get("SMTP_PORT", "587"))
        self.username = env.get("SMTP_USERNAME", "")
        self.password = env.get("SMTP_PASSWORD", "")
        self.sender_email = env.get("SENDER_EMAIL", "").strip()
        self.sender_name = env.get("SENDER_NAME", "BhoomiSetu").strip() or "BhoomiSetu"
        self.timeout_seconds = float(env.get("NOTIFICATION_PROVIDER_TIMEOUT_SECONDS", "15"))

    def is_configured(self) -> bool:
        return bool(self.host and self.sender_email)

    async def send(self, recipient: str, subject: str | None, message: str) -> dict[str, Any]:
        if not self.is_configured():
            raise ProviderError("SMTP provider is not configured.")
        return await asyncio.wait_for(
            asyncio.to_thread(self._send_sync, recipient, subject or "Land acquisition update", message),
            timeout=self.timeout_seconds + 2,
        )

    def _send_sync(self, recipient: str, subject: str, body: str) -> dict[str, Any]:
        email = EmailMessage()
        email["Subject"] = subject
        email["From"] = f"{self.sender_name} <{self.sender_email}>"
        email["To"] = recipient
        email.set_content(body)
        try:
            with smtplib.SMTP(self.host, self.port, timeout=self.timeout_seconds) as smtp:
                smtp.ehlo()
                smtp.starttls()
                smtp.ehlo()
                if self.username:
                    smtp.login(self.username, self.password)
                refused = smtp.send_message(email)
        except (smtplib.SMTPException, OSError, TimeoutError) as exc:
            # Provider exception text may contain addresses; log only exception class.
            logger.warning("SMTP submission failed (%s)", type(exc).__name__)
            raise ProviderError(f"SMTP submission failed ({type(exc).__name__}).") from exc
        if refused:
            raise ProviderError("SMTP server refused one or more recipients.")
        # SMTP acceptance is not a delivery receipt.
        return {"delivery_status": "sent", "provider_reference_id": None}


class HTTPGatewaySMSProvider(NotificationProvider):
    """Generic configurable SMS gateway adapter using a bearer token.

    The gateway is expected to accept JSON fields ``to``, ``message``,
    ``sender_id``, and ``template_id``, then return JSON with optional
    ``id``/``reference_id`` and ``status``. Sender/template identifiers support
    provider compliance workflows (including India DLT registrations).
    """

    channel = "sms"

    def __init__(self, environ=None):
        env = os.environ if environ is None else environ
        self.url = env.get("SMS_GATEWAY_URL", "").strip()
        self.token = env.get("SMS_API_TOKEN", "")
        self.sender_id = env.get("SMS_SENDER_ID", "").strip()
        self.template_id = env.get("SMS_DLT_TEMPLATE_ID", "").strip()
        self.timeout_seconds = float(env.get("NOTIFICATION_PROVIDER_TIMEOUT_SECONDS", "15"))

    def is_configured(self) -> bool:
        # Sender and DLT template are mandatory to avoid unregistered-template sends.
        return bool(self.url and self.token and self.sender_id and self.template_id)

    async def send(self, recipient: str, subject: str | None, message: str) -> dict[str, Any]:
        if not self.is_configured():
            raise ProviderError("SMS gateway is not configured with credentials, sender ID, and DLT template ID.")
        payload = json.dumps({
            "to": recipient,
            "message": message,
            "sender_id": self.sender_id,
            "template_id": self.template_id,
        }).encode("utf-8")
        request = urllib.request.Request(
            self.url,
            data=payload,
            method="POST",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
        )
        try:
            response_bytes = await asyncio.wait_for(
                asyncio.to_thread(self._urlopen, request),
                timeout=self.timeout_seconds + 2,
            )
            response_data = json.loads(response_bytes.decode("utf-8") or "{}")
        except asyncio.TimeoutError as exc:
            logger.warning("SMS gateway timed out")
            raise ProviderError("SMS gateway timed out.") from exc
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            logger.warning("SMS gateway submission failed (%s)", type(exc).__name__)
            raise ProviderError(f"SMS gateway submission failed ({type(exc).__name__}).") from exc
        provider_status = str(response_data.get("status", "submitted")).lower()
        status_map = {
            "queued": "submitted", "accepted": "submitted", "submitted": "submitted",
            "sent": "sent", "delivered": "delivered", "failed": "failed",
        }
        return {
            "delivery_status": status_map.get(provider_status, "unknown"),
            "provider_reference_id": response_data.get("reference_id") or response_data.get("id"),
        }

    def _urlopen(self, request):
        with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
            if response.status < 200 or response.status >= 300:
                raise ProviderError(f"SMS gateway returned HTTP {response.status}.")
            return response.read()


class ExplicitDemoProvider(NotificationProvider):
    """Explicitly simulated provider; never reports a real send or delivery."""

    def __init__(self, channel: str):
        self.channel = channel

    async def send(self, recipient: str, subject: str | None, message: str) -> dict[str, Any]:
        return {"delivery_status": "unknown", "provider_reference_id": None, "simulated": True}


EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
PHONE_PATTERN = re.compile(r"^\+?[1-9]\d{7,14}$")


def normalize_email(value: str | None) -> str | None:
    if not value:
        return None
    candidate = value.strip()
    return candidate if EMAIL_PATTERN.fullmatch(candidate) else None


def normalize_phone(value: str | None) -> str | None:
    if not value:
        return None
    candidate = re.sub(r"[\s().-]", "", value)
    return candidate if PHONE_PATTERN.fullmatch(candidate) else None
