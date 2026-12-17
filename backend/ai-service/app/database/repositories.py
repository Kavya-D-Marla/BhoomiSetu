"""SQLAlchemy repositories that preserve existing service-facing shapes."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import sessionmaker

from ..models import (
    ActivityDependencyModel,
    ConversationMessageModel,
    ConversationModel,
    DatasetModel,
    LandownerModel,
    NotificationApprovalModel,
    NotificationDeliveryEventModel,
    NotificationModel,
    ParcelLandownerModel,
    ParcelModel,
    ProjectModel,
    SchedulingActivityModel,
    SchedulingResultModel,
)
from ..schemas.chat_schema import ChatTurn
from ..schemas.notification_schema import NotificationDraft, NotificationHistoryItem


class DatabaseDatasetStore:
    """Persistent replacement for DatasetSchema's normalized in-memory state."""

    def __init__(self, session_factory: sessionmaker):
        self.session_factory = session_factory
        self.data: dict[str, Any] | None = None
        self.source_filename: str | None = None
        self.upload_errors: list[Any] = []
        self.upload_warnings: list[Any] = []
        self.upload_stats: Any = None
        self.column_validation: Any = None
        self.processed_at: str | None = None
        self.is_processed = False
        self.scheduling_dependencies: dict[str, Any] = {}
        self.scheduling_results: dict[str, Any] = {}
        self.notification_store = None
        self.load_latest()

    def load_latest(self) -> None:
        with self.session_factory() as session:
            dataset = session.scalar(select(DatasetModel).order_by(DatasetModel.uploaded_at.desc()).limit(1))
            if dataset is None or dataset.upload_status != "success":
                return
            self._load_dataset(session, dataset)
            self._load_scheduling(session)

    def _load_dataset(self, session, dataset: DatasetModel) -> None:
        projects = session.scalars(select(ProjectModel).where(ProjectModel.dataset_id == dataset.id)).all()
        parcels = session.scalars(select(ParcelModel).where(ParcelModel.dataset_id == dataset.id)).all()
        owners = session.scalars(select(LandownerModel).where(LandownerModel.dataset_id == dataset.id)).all()
        links = session.scalars(
            select(ParcelLandownerModel).join(ParcelModel, ParcelLandownerModel.parcel_id_fk == ParcelModel.id).where(ParcelModel.dataset_id == dataset.id)
        ).all()
        owner_by_id = {owner.id: owner for owner in owners}
        parcel_by_id = {parcel.id: parcel for parcel in parcels}
        link_by_parcel: dict[int, list[ParcelLandownerModel]] = defaultdict(list)
        for link in links:
            link_by_parcel[link.parcel_id_fk].append(link)
        parcel_dict: dict[str, dict[str, Any]] = {}
        records: list[dict[str, Any]] = []
        for parcel in parcels:
            parcel_records = []
            for link in link_by_parcel[parcel.id]:
                owner = owner_by_id[link.landowner_id_fk]
                record = {
                    "parcel_id": parcel.parcel_id,
                    "landowner_id": owner.landowner_id,
                    "project_id": parcel.project_id,
                    "landowner_name": owner.landowner_name,
                    "phone_number": owner.phone_number,
                    "email": owner.email,
                    "address": owner.address,
                    "owner_sequence_in_parcel": link.owner_sequence_in_parcel,
                    "reason": " | ".join(parcel.reasons) if parcel.reasons else None,
                    "delay_time": parcel.delay_days,
                    "is_delayed": parcel.is_delayed,
                    "row_index": None,
                }
                parcel_records.append(record)
                records.append(record)
            parcel_dict[parcel.parcel_id] = {
                "parcel_id": parcel.parcel_id,
                "project_id": parcel.project_id,
                "records": parcel_records,
                "landowner_ids": [record["landowner_id"] for record in parcel_records],
                "is_delayed": parcel.is_delayed,
                "delay_days": parcel.delay_days,
                "delay_values": set(parcel.delay_values or []),
                "reasons": set(parcel.reasons or []),
                "inconsistent": parcel.inconsistent,
            }
        project_dict = {}
        for project in projects:
            project_parcels = [parcel for parcel in parcels if parcel.project_id == project.project_id]
            project_records = [record for record in records if record["project_id"] == project.project_id]
            delayed = sum(1 for parcel in project_parcels if parcel.is_delayed)
            distribution: dict[str, int] = {}
            for parcel in project_parcels:
                for reason in parcel.reasons or []:
                    distribution[reason] = distribution.get(reason, 0) + 1
            project_dict[project.project_id] = {
                "project_id": project.project_id,
                "total_records": len(project_records),
                "total_parcels": len(project_parcels),
                "unique_parcel_count": len(project_parcels),
                "unique_landowner_count": len({record["landowner_id"] for record in project_records}),
                "delayed_parcel_count": delayed,
                "non_delayed_parcel_count": len(project_parcels) - delayed,
                "delayed_unique_parcels": delayed,
                "non_delayed_unique_parcels": len(project_parcels) - delayed,
                "total_owner_parcel_records": len(project_records),
                "reason_distribution": distribution,
            }
        landowner_dict = {}
        for owner in owners:
            owner_parcels = [parcel_by_id[link.parcel_id_fk].parcel_id for link in links if link.landowner_id_fk == owner.id]
            owner_sequences = [link.owner_sequence_in_parcel for link in links if link.landowner_id_fk == owner.id and link.owner_sequence_in_parcel is not None]
            landowner_dict[owner.landowner_id] = {
                "landowner_id": owner.landowner_id,
                "landowner_name": owner.landowner_name,
                "phone_number": owner.phone_number,
                "email": owner.email,
                "address": owner.address,
                "parcels": list(dict.fromkeys(owner_parcels)),
                "owner_sequences": list(dict.fromkeys(owner_sequences)),
            }
        reason_distribution: dict[str, int] = {}
        for parcel in parcels:
            for reason in parcel.reasons or []:
                reason_distribution[reason] = reason_distribution.get(reason, 0) + 1
        self.data = {
            "status": "success",
            "errors": self.upload_errors,
            "warnings": self.upload_warnings,
            "records": records,
            "parcels": parcel_dict,
            "landowners": landowner_dict,
            "projects": project_dict,
            "stats": {
                "total_records": len(records),
                "unique_projects": len(projects),
                "unique_parcels": len(parcels),
                "unique_landowners": len(owners),
                "total_owner_parcel_records": len(records),
                "delayed_unique_parcels": sum(1 for parcel in parcels if parcel.is_delayed),
                "non_delayed_unique_parcels": sum(1 for parcel in parcels if not parcel.is_delayed),
                "delay_reason_distribution": reason_distribution,
            },
                "total_records": len(records),
        }
        self.source_filename = dataset.source_filename
        self.processed_at = dataset.uploaded_at.isoformat()
        self.upload_errors = dataset.upload_errors or []
        self.upload_warnings = dataset.upload_warnings or []
        self.upload_stats = dataset.stats
        self.column_validation = dataset.column_validation
        self.is_processed = True

    def set_dataset(self, result: dict[str, Any], source_filename: str, errors, warnings, stats, column_validation) -> None:
        now = datetime.now(timezone.utc)
        with self.session_factory.begin() as session:
            dataset = DatasetModel(
                source_filename=source_filename,
                uploaded_at=now,
                upload_status="success",
                upload_errors=[item.model_dump() if hasattr(item, "model_dump") else item for item in errors],
                upload_warnings=[item.model_dump() if hasattr(item, "model_dump") else item for item in warnings],
                stats=stats.model_dump() if hasattr(stats, "model_dump") else stats,
                column_validation=column_validation.model_dump() if hasattr(column_validation, "model_dump") else column_validation,
            )
            session.add(dataset)
            session.flush()
            project_models = {}
            for project_id in result.get("projects", {}):
                model = ProjectModel(dataset_id=dataset.id, project_id=project_id, created_at=now)
                session.add(model)
                project_models[project_id] = model
            owner_models = {}
            for owner_id, owner in result.get("landowners", {}).items():
                model = LandownerModel(
                    dataset_id=dataset.id,
                    landowner_id=owner_id,
                    landowner_name=owner.get("landowner_name"),
                    phone_number=owner.get("phone_number"),
                    email=owner.get("email"),
                    address=owner.get("address"),
                )
                session.add(model)
                owner_models[owner_id] = model
            session.flush()
            parcel_models = {}
            for parcel_id, parcel in result.get("parcels", {}).items():
                model = ParcelModel(
                    dataset_id=dataset.id,
                    project_id=parcel.get("project_id"),
                    parcel_id=parcel_id,
                    is_delayed=bool(parcel.get("is_delayed")),
                    delay_days=parcel.get("delay_days"),
                    delay_values=sorted(parcel.get("delay_values", set())),
                    reasons=sorted(parcel.get("reasons", set())),
                    inconsistent=bool(parcel.get("inconsistent")),
                )
                session.add(model)
                parcel_models[parcel_id] = model
            session.flush()
            for parcel_id, parcel in result.get("parcels", {}).items():
                for record in parcel.get("records", []):
                    session.add(ParcelLandownerModel(
                        parcel_id_fk=parcel_models[parcel_id].id,
                        landowner_id_fk=owner_models[record["landowner_id"]].id,
                        owner_sequence_in_parcel=record.get("owner_sequence_in_parcel"),
                    ))
        self.data = result
        self.source_filename = source_filename
        self.upload_errors = errors
        self.upload_warnings = warnings
        self.upload_stats = stats
        self.column_validation = column_validation
        self.processed_at = now.isoformat()
        self.is_processed = True
        self.scheduling_dependencies = {}
        self.scheduling_results = {}
        self.load_latest()

    def save_scheduling_dependencies(self, project_id: str, activities: list[dict[str, Any]]) -> None:
        with self.session_factory.begin() as session:
            session.execute(delete(ActivityDependencyModel).where(ActivityDependencyModel.project_id == project_id))
            session.execute(delete(SchedulingActivityModel).where(SchedulingActivityModel.project_id == project_id))
            for activity in activities:
                session.add(SchedulingActivityModel(project_id=project_id, **activity))
                for predecessor in activity.get("depends_on", []):
                    session.add(ActivityDependencyModel(project_id=project_id, activity_id=activity["activity_id"], predecessor_activity_id=predecessor))
        self.scheduling_dependencies[project_id] = activities

    def save_scheduling_result(self, project_id: str, result: dict[str, Any]) -> None:
        with self.session_factory.begin() as session:
            existing = session.scalar(select(SchedulingResultModel).where(SchedulingResultModel.project_id == project_id))
            if existing:
                existing.result = result
                existing.calculated_at = datetime.now(timezone.utc)
            else:
                session.add(SchedulingResultModel(project_id=project_id, result=result, calculated_at=datetime.now(timezone.utc)))
        self.scheduling_results[project_id] = result

    def _load_scheduling(self, session) -> None:
        activities = session.scalars(select(SchedulingActivityModel)).all()
        by_project: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for activity in activities:
            by_project[activity.project_id].append({
                "activity_id": activity.activity_id,
                "parcel_id": activity.parcel_id,
                "activity_name": activity.activity_name,
                "duration_days": activity.duration_days,
                "duration_source": activity.duration_source,
                "ml_predicted_delay_days": activity.ml_predicted_delay_days,
                "depends_on": activity.depends_on or [],
                "scheduling_warnings": activity.scheduling_warnings or [],
            })
        self.scheduling_dependencies = dict(by_project)
        results = session.scalars(select(SchedulingResultModel)).all()
        self.scheduling_results = {item.project_id: item.result for item in results}

    def clear_dataset(self) -> None:
        with self.session_factory.begin() as session:
            session.execute(delete(DatasetModel))
            session.execute(delete(SchedulingResultModel))
            session.execute(delete(SchedulingActivityModel))
            session.execute(delete(ActivityDependencyModel))
        self.data = None
        self.is_processed = False
        self.source_filename = None
        self.scheduling_dependencies = {}
        self.scheduling_results = {}


class DatabaseConversationStore:
    def __init__(self, session_factory: sessionmaker):
        self.session_factory = session_factory

    def create(self, title: str | None = None) -> dict[str, Any]:
        from uuid import uuid4
        now = datetime.now(timezone.utc)
        item = ConversationModel(conversation_id=str(uuid4()), title=title or "Land acquisition officer conversation", created_at=now, updated_at=now)
        with self.session_factory.begin() as session:
            session.add(item)
        return self.get(item.conversation_id)

    def get(self, conversation_id: str) -> dict[str, Any] | None:
        with self.session_factory() as session:
            item = session.scalar(select(ConversationModel).where(ConversationModel.conversation_id == conversation_id))
            if item is None:
                return None
            messages = session.scalars(select(ConversationMessageModel).where(ConversationMessageModel.conversation_id_fk == item.id).order_by(ConversationMessageModel.timestamp)).all()
            return {
                "conversation_id": item.conversation_id, "title": item.title,
                "created_at": item.created_at, "updated_at": item.updated_at,
                "messages": [ChatTurn(user_question=m.user_question, assistant_response=m.assistant_response, detected_intent=m.detected_intent, referenced_projects=m.referenced_projects or [], referenced_parcels=m.referenced_parcels or [], supporting_data=m.supporting_data or {}, timestamp=m.timestamp, response_source=m.response_source) for m in messages],
            }

    def save_turn(self, conversation_id: str, turn: ChatTurn) -> dict[str, Any]:
        with self.session_factory.begin() as session:
            conversation = session.scalar(select(ConversationModel).where(ConversationModel.conversation_id == conversation_id))
            if conversation is None:
                raise KeyError(conversation_id)
            conversation.updated_at = turn.timestamp
            session.add(ConversationMessageModel(conversation_id_fk=conversation.id, user_question=turn.user_question, assistant_response=turn.assistant_response, detected_intent=turn.detected_intent, referenced_projects=turn.referenced_projects, referenced_parcels=turn.referenced_parcels, supporting_data=turn.supporting_data, response_source=turn.response_source, timestamp=turn.timestamp))
        return self.get(conversation_id)

    def delete(self, conversation_id: str) -> bool:
        with self.session_factory.begin() as session:
            item = session.scalar(select(ConversationModel).where(ConversationModel.conversation_id == conversation_id))
            if item is None:
                return False
            session.delete(item)
            return True

    def clear(self) -> None:
        with self.session_factory.begin() as session:
            session.execute(delete(ConversationModel))


class DatabaseNotificationStore:
    """Notification repository adapter; service compatibility methods are preserved."""

    def __init__(self, session_factory: sessionmaker):
        self.session_factory = session_factory
        self._send_locks: dict[str, Any] = {}

    def _notification_model(self, session, notification_id: str):
        return session.scalar(select(NotificationModel).where(NotificationModel.notification_id == notification_id))

    @staticmethod
    def _model_to_draft(item: NotificationModel) -> NotificationDraft:
        return NotificationDraft(notification_id=item.notification_id, project_id=item.project_id, parcel_id=item.parcel_id, landowner_id=item.landowner_id, landowner_name=None, channel=item.channel, recipient=item.recipient, subject=item.subject, message=item.message, reasons=item.reasons or [], recommendation_actions=item.recommendation_actions or [], message_template_version=item.message_template_version, approval_status=item.approval_status, approved_by_officer_id=item.approved_by_officer_id, approved_at=item.approved_at, delivery_status=item.delivery_status, provider_reference_id=item.provider_reference_id, submission_timestamp=item.submission_timestamp, failure_reason=item.failure_reason, simulated=item.simulated, created_at=item.created_at, updated_at=item.updated_at)

    def add(self, draft: NotificationDraft) -> None:
        with self.session_factory.begin() as session:
            session.add(NotificationModel(**draft.model_dump(exclude={"landowner_name"})))

    def get(self, notification_id: str) -> NotificationDraft | None:
        with self.session_factory() as session:
            item = session.scalar(select(NotificationModel).where(NotificationModel.notification_id == notification_id))
            return self._model_to_draft(item) if item else None

    def update(self, draft: NotificationDraft) -> None:
        with self.session_factory.begin() as session:
            item = session.scalar(select(NotificationModel).where(NotificationModel.notification_id == draft.notification_id))
            if item is None:
                session.add(NotificationModel(**draft.model_dump(exclude={"landowner_name"})))
            else:
                for key, value in draft.model_dump(exclude={"landowner_name"}).items():
                    setattr(item, key, value)

    def list_project(self, project_id: str) -> list[NotificationHistoryItem]:
        with self.session_factory() as session:
            items = session.scalars(select(NotificationModel).where(NotificationModel.project_id == project_id).order_by(NotificationModel.created_at)).all()
            return [NotificationHistoryItem(notification_id=item.notification_id, project_id=item.project_id, parcel_id=item.parcel_id, landowner_id=item.landowner_id, channel=item.channel, message_template_version=item.message_template_version, approval_status=item.approval_status, approved_by_officer_id=item.approved_by_officer_id, approved_at=item.approved_at, submission_timestamp=item.submission_timestamp, provider_reference_id=item.provider_reference_id, delivery_status=item.delivery_status, failure_reason=item.failure_reason, simulated=item.simulated, created_at=item.created_at) for item in items]

    def find_matching(self, parcel_id: str, template: str, reasons: list[str], submitted: bool) -> list[NotificationDraft]:
        with self.session_factory() as session:
            items = session.scalars(select(NotificationModel).where(NotificationModel.parcel_id == parcel_id, NotificationModel.message_template_version == template)).all()
            return [self._model_to_draft(item) for item in items if (item.submission_timestamp is not None) == submitted and (item.reasons or []) == reasons]

    def get_idempotency(self, key: str) -> NotificationDraft | None:
        with self.session_factory() as session:
            item = session.scalar(select(NotificationModel).where(NotificationModel.idempotency_key == key))
            return self._model_to_draft(item) if item else None

    def set_idempotency(self, notification_id: str, key: str) -> None:
        with self.session_factory.begin() as session:
            item = session.scalar(select(NotificationModel).where(NotificationModel.notification_id == notification_id))
            if item:
                item.idempotency_key = key

    def record_approval(self, notification_id: str, officer_id: str, approved_at: datetime) -> None:
        with self.session_factory.begin() as session:
            item = session.scalar(select(NotificationModel).where(NotificationModel.notification_id == notification_id))
            if item:
                session.add(NotificationApprovalModel(notification_id_fk=item.id, officer_id=officer_id, approved_at=approved_at))

    def record_delivery_event(self, notification_id: str, reference_id: str | None, delivery_status: str, failure_reason: str | None) -> None:
        with self.session_factory.begin() as session:
            item = session.scalar(select(NotificationModel).where(NotificationModel.notification_id == notification_id))
            if item:
                session.add(NotificationDeliveryEventModel(notification_id_fk=item.id, provider_reference_id=reference_id, delivery_status=delivery_status, failure_reason=failure_reason, received_at=datetime.now(timezone.utc)))

    def clear(self) -> None:
        with self.session_factory.begin() as session:
            session.execute(delete(NotificationModel))
