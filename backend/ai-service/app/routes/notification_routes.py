"""Phase 6 notification preview, approval, sending, and audit routes."""

import json
import logging
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Header, HTTPException, Request, status
from pydantic import ValidationError

from ..schemas.notification_schema import (
    DraftNotificationRequest,
    DraftsResponse,
    EligibilityResponse,
    NotificationActionResponse,
    NotificationDraft,
    NotificationHistoryResponse,
    ProviderWebhookPayload,
    SendNotificationRequest,
    UpdateDraftRequest,
)
from ..services.notification_service import NotificationError, NotificationService
from ..services.officer_auth import OfficerAuthenticator, OfficerPrincipal

logger = logging.getLogger(__name__)


class NotificationRoutes:
    def __init__(self, dataset_store, notification_service: NotificationService, authenticator: OfficerAuthenticator | None = None):
        self.dataset_store = dataset_store
        self.service = notification_service
        self.authenticator = authenticator
        self.routes = APIRouter()
        self._register_routes()

    def _register_routes(self) -> None:
        self.routes.add_api_route("/notifications/eligible-landowners/{project_id}", self.eligible_post, methods=["POST"], response_model=EligibilityResponse)
        self.routes.add_api_route("/notifications/eligible-landowners/{project_id}", self.eligible_get, methods=["GET"], response_model=EligibilityResponse)
        self.routes.add_api_route("/notifications/drafts/{parcel_id}", self.create_drafts, methods=["POST"], response_model=DraftsResponse)
        self.routes.add_api_route("/notifications/drafts/{notification_id}", self.get_draft, methods=["GET"], response_model=NotificationActionResponse)
        self.routes.add_api_route("/notifications/drafts/{notification_id}", self.update_draft, methods=["PATCH"], response_model=NotificationActionResponse)
        self.routes.add_api_route("/notifications/{notification_id}/approve", self.approve, methods=["POST"], response_model=NotificationActionResponse)
        self.routes.add_api_route("/notifications/{notification_id}/send", self.send, methods=["POST"], response_model=NotificationActionResponse)
        self.routes.add_api_route("/notifications/history/{project_id}", self.history, methods=["GET"], response_model=NotificationHistoryResponse)
        self.routes.add_api_route("/notifications/status/{notification_id}", self.get_status, methods=["GET"], response_model=NotificationActionResponse)
        self.routes.add_api_route("/notifications/provider-webhook", self.webhook, methods=["POST"], response_model=NotificationActionResponse)

    def _principal(self, request: Request) -> OfficerPrincipal:
        if self.authenticator is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Officer authentication is not connected. Approval and live sending are disabled until the host application supplies a verified authenticator.",
            )
        principal = self.authenticator.authenticate_request(request)
        if principal is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authenticated officer credentials are required.")
        if not principal.officer_id or not ({"officer", "admin"} & set(principal.roles)):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="An authorized officer role is required.")
        return principal

    @staticmethod
    def _public_draft(draft: NotificationDraft) -> NotificationDraft:
        """Return draft with recipient masked; full contact stays server-side."""
        value = draft.model_copy(deep=True)
        if value.channel == "email":
            local, _, domain = value.recipient.partition("@")
            value.recipient = f"{local[:1]}***@{domain}" if domain else "***"
        else:
            digits = re.sub(r"\D", "", value.recipient)
            value.recipient = f"***{digits[-4:]}" if digits else "***"
        return value

    @staticmethod
    def _translate_error(exc: NotificationError) -> HTTPException:
        message = str(exc)
        code = status.HTTP_404_NOT_FOUND if "not found" in message or "wasn't found" in message else status.HTTP_422_UNPROCESSABLE_CONTENT
        return HTTPException(status_code=code, detail=message)

    def _eligible_response(self, project_id: str) -> EligibilityResponse:
        try:
            eligible, excluded = self.service.eligible_for_project(project_id)
        except NotificationError as exc:
            raise self._translate_error(exc) from exc
        return EligibilityResponse(project_id=project_id, eligible_landowners=eligible, excluded_parcels=excluded, generated_at=datetime.now(timezone.utc))

    async def eligible_post(self, project_id: str) -> EligibilityResponse:
        return self._eligible_response(project_id)

    async def eligible_get(self, project_id: str) -> EligibilityResponse:
        return self._eligible_response(project_id)

    async def create_drafts(self, parcel_id: str, payload: DraftNotificationRequest) -> DraftsResponse:
        try:
            drafts, skipped = self.service.create_drafts(parcel_id, payload.channels, payload.new_communication)
        except NotificationError as exc:
            raise self._translate_error(exc) from exc
        project_id = drafts[0].project_id if drafts else ""
        if not project_id:
            parcel = (self.dataset_store.data or {}).get("parcels", {}).get(parcel_id)
            project_id = parcel.get("project_id", "") if parcel else ""
        return DraftsResponse(
            project_id=project_id,
            parcel_id=parcel_id,
            drafts=[self._public_draft(draft) for draft in drafts],
            skipped=skipped,
        )

    async def get_draft(self, notification_id: str) -> NotificationActionResponse:
        draft = self.service.get_draft(notification_id)
        if draft is None:
            raise HTTPException(status_code=404, detail="Notification draft was not found.")
        return NotificationActionResponse(success=True, notification=self._public_draft(draft))

    async def update_draft(self, notification_id: str, payload: UpdateDraftRequest) -> NotificationActionResponse:
        try:
            draft = self.service.update_draft(notification_id, payload.subject, payload.message)
        except NotificationError as exc:
            raise self._translate_error(exc) from exc
        return NotificationActionResponse(success=True, notification=self._public_draft(draft), message="Draft updated. Previous approval, if any, was cleared.")

    async def approve(self, notification_id: str, request: Request) -> NotificationActionResponse:
        principal = self._principal(request)
        try:
            draft = self.service.approve(notification_id, principal.officer_id)
        except NotificationError as exc:
            raise self._translate_error(exc) from exc
        return NotificationActionResponse(success=True, notification=self._public_draft(draft), message="Notification approved; it has not been sent.")

    async def send(
        self,
        notification_id: str,
        request: Request,
        payload: SendNotificationRequest,
        idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ) -> NotificationActionResponse:
        self._principal(request)
        if not idempotency_key or not idempotency_key.strip():
            raise HTTPException(status_code=400, detail="Idempotency-Key header is required.")
        try:
            draft = await self.service.send(notification_id, idempotency_key.strip(), payload.demo_simulation)
        except NotificationError as exc:
            raise self._translate_error(exc) from exc
        message = "Simulated only; no provider was contacted." if draft.simulated else f"Provider submission result: {draft.delivery_status}. This is not a delivery confirmation unless status is delivered."
        return NotificationActionResponse(success=draft.delivery_status != "failed", notification=self._public_draft(draft), message=message)

    async def history(self, project_id: str) -> NotificationHistoryResponse:
        notifications = self.service.history(project_id)
        return NotificationHistoryResponse(project_id=project_id, notifications=notifications, count=len(notifications))

    async def get_status(self, notification_id: str) -> NotificationActionResponse:
        draft = self.service.get_draft(notification_id)
        if draft is None:
            raise HTTPException(status_code=404, detail="Notification was not found.")
        return NotificationActionResponse(success=True, notification=self._public_draft(draft))

    async def webhook(self, request: Request, x_provider_signature: str | None = Header(default=None)) -> NotificationActionResponse:
        raw_body = await request.body()
        if not self.service.verify_webhook(raw_body, x_provider_signature):
            raise HTTPException(status_code=401, detail="Invalid or missing provider webhook signature.")
        try:
            payload = ProviderWebhookPayload.model_validate_json(raw_body)
            draft = self.service.apply_webhook(
                payload.notification_id,
                payload.provider_reference_id,
                payload.status,
                payload.failure_reason,
            )
        except (ValidationError, NotificationError) as exc:
            raise HTTPException(status_code=422, detail="Invalid notification webhook event.") from exc
        return NotificationActionResponse(success=True, notification=self._public_draft(draft), message="Provider status recorded.")
