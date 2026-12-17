"""Deterministic retrieval and conversational orchestration for Phase 4."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from ..schemas.chat_schema import ChatIntent, ChatTurn
from .analysis_service import DelayAnalysisService
from .llm_provider import ExplanationProvider


class ConversationStore:
    """Process-local conversation repository with a future DB-friendly API."""

    def __init__(self) -> None:
        self._items: dict[str, dict[str, Any]] = {}

    def create(self, title: str | None = None) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        conversation = {
            "conversation_id": str(uuid4()),
            "title": title or "Land acquisition officer conversation",
            "created_at": now,
            "updated_at": now,
            "messages": [],
        }
        self._items[conversation["conversation_id"]] = conversation
        return conversation

    def get(self, conversation_id: str) -> dict[str, Any] | None:
        return self._items.get(conversation_id)

    def save_turn(self, conversation_id: str, turn: ChatTurn) -> dict[str, Any]:
        conversation = self._items[conversation_id]
        conversation["messages"].append(turn)
        conversation["updated_at"] = turn.timestamp
        return conversation

    def delete(self, conversation_id: str) -> bool:
        return self._items.pop(conversation_id, None) is not None

    def clear(self) -> None:
        self._items.clear()


class ChatLLMProvider:
    """Optional provider used only to phrase already-grounded context."""

    def __init__(self, provider: ExplanationProvider | None = None) -> None:
        self.provider = provider

    def answer(self, question: str, context: dict[str, Any]) -> str:
        if self.provider is None:
            raise RuntimeError("chat LLM unavailable")
        # ExplanationProvider is intentionally narrow and safe for this first
        # provider implementation. A future provider can implement a dedicated
        # grounded-chat method without changing retrieval or API code.
        grounded_reasons = context.get("ml_delay_reasons", [])
        return self.provider.explain_delay(
            parcel_id=context.get("primary_parcel", "not specified"),
            project_id=context.get("primary_project"),
            delay_days=context.get("predicted_delay_days"),
            reasons=grounded_reasons,
        )


class ChatService:
    """Retrieve facts from Phase 1–3 services and answer officer questions."""

    def __init__(
        self,
        conversation_store: ConversationStore | None = None,
        chat_provider: ChatLLMProvider | None = None,
        dataset_store: Any | None = None,
    ) -> None:
        self.conversations = conversation_store or ConversationStore()
        self.analysis_service = DelayAnalysisService()
        self.chat_provider = chat_provider or ChatLLMProvider()
        self.dataset_store = dataset_store

    @staticmethod
    def detect_intent(question: str) -> ChatIntent:
        text = question.casefold()
        if any(term in text for term in ("critical path", "critical activities", "critical route")):
            return "critical_path"
        if any(term in text for term in ("compare", "comparison", "highest delay", "most delayed", "which project")):
            return "project_comparison"
        if any(term in text for term in ("dataset", "total projects", "total parcels", "total landowners", "how many projects", "how many parcels", "how many landowners", "statistics", "stats")):
            return "dataset_information"
        if any(term in text for term in ("recommend", "what should", "action", "next step")):
            return "recommendations"
        if any(term in text for term in ("schedule", "duration", "simultaneously", "parallel", "depend", "float", "slack")):
            return "scheduling"
        if any(term in text for term in ("why", "reason", "delay analysis", "why delayed")):
            return "delay_analysis"
        if "parcel" in text or "landowner" in text or "owner" in text:
            return "parcel_information"
        if any(term in text for term in ("project", "projects")):
            return "project_information"
        return "unknown"

    @staticmethod
    def _ids_in_question(question: str, candidates: list[str], label: str) -> list[str]:
        text = question.casefold()
        return [candidate for candidate in candidates if candidate.casefold() in text]

    @staticmethod
    def _safe_landowner(landowner: dict[str, Any]) -> dict[str, Any]:
        # Names and IDs are useful references; contact data is deliberately
        # excluded unless a future authorized workflow explicitly permits it.
        return {
            "landowner_id": landowner.get("landowner_id"),
            "landowner_name": landowner.get("landowner_name"),
            "owner_sequence_in_parcel": landowner.get("owner_sequence_in_parcel"),
        }

    def _project_ids(self, result: dict[str, Any]) -> list[str]:
        return sorted(result.get("projects", {}).keys())

    def _parcel_ids(self, result: dict[str, Any]) -> list[str]:
        return sorted(result.get("parcels", {}).keys())

    def _extract_references(self, question: str, result: dict[str, Any]) -> tuple[list[str], list[str]]:
        project_ids = self._ids_in_question(question, self._project_ids(result), "project")
        parcel_ids = self._ids_in_question(question, self._parcel_ids(result), "parcel")

        # Preserve explicit IDs even when they are absent from the dataset so
        # the response can clearly say that the requested entity is missing.
        for label, collection in (("project", project_ids), ("parcel", parcel_ids)):
            pattern = rf"\b{label}[-_][A-Za-z0-9._-]+"
            for match in re.findall(pattern, question, flags=re.IGNORECASE):
                if match.casefold() not in {item.casefold() for item in collection}:
                    collection.append(match)
        return project_ids, parcel_ids

    def _dataset_context(self, result: dict[str, Any]) -> dict[str, Any]:
        stats = result.get("stats") or {}
        return {
            "total_projects": stats.get("unique_projects", 0),
            "total_affected_parcels": stats.get("unique_parcels", 0),
            "total_landowners": stats.get("unique_landowners", 0),
            "delayed_parcels": stats.get("delayed_unique_parcels", 0),
            "non_delayed_parcels": stats.get("non_delayed_unique_parcels", 0),
        }

    def _parcel_context(self, result: dict[str, Any], parcel_id: str) -> dict[str, Any] | None:
        parcel = result.get("parcels", {}).get(parcel_id)
        if parcel is None:
            return None
        detail = {
            "parcel_id": parcel_id,
            "project_id": parcel.get("project_id"),
            "landowner_count": len(set(parcel.get("landowner_ids", []))),
            "landowners": [self._safe_landowner(owner) for owner in parcel.get("records", [])],
            "is_delayed": bool(parcel.get("is_delayed")),
            "predicted_delay_days": parcel.get("delay_days"),
            "ml_delay_reasons": sorted(parcel.get("reasons", [])),
            "prediction_consistency": "inconsistent" if parcel.get("inconsistent") else "consistent",
        }
        # Preserve unique landowners in chatbot context.
        detail["landowners"] = list({
            owner["landowner_id"]: owner for owner in detail["landowners"]
        }.values())
        return detail

    def _project_context(self, result: dict[str, Any], project_id: str) -> dict[str, Any] | None:
        if project_id not in result.get("projects", {}):
            return None
        analysis = self.analysis_service.analyze_project(result, project_id)
        if analysis is None:
            return None
        scheduling_store = self.dataset_store.scheduling_results if self.dataset_store is not None else {}
        scheduling = scheduling_store.get(project_id)
        return {
            "project_id": project_id,
            "unique_parcels": analysis.total_unique_parcels,
            "delayed_parcels": analysis.delayed_unique_parcels,
            "non_delayed_parcels": analysis.non_delayed_unique_parcels,
            "total_owner_parcel_records": analysis.total_owner_parcel_records,
            "delay_reason_distribution": analysis.delay_reason_distribution,
            "predicted_delay_days_total": analysis.total_predicted_delay_days,
            "scheduling_available": scheduling is not None,
            "schedule": self._safe_schedule(scheduling) if scheduling else None,
        }

    @staticmethod
    def _safe_schedule(schedule: dict[str, Any]) -> dict[str, Any]:
        return {
            "total_estimated_acquisition_duration_days": schedule.get("total_estimated_acquisition_duration_days"),
            "critical_path": schedule.get("critical_path", []),
            "critical_path_duration_days": schedule.get("critical_path_duration_days"),
            "activities_that_can_proceed_simultaneously": schedule.get("activities_that_can_proceed_simultaneously", []),
            "activities": [
                {
                    "activity_id": item.get("activity_id"),
                    "activity_name": item.get("activity_name"),
                    "parcel_id": item.get("parcel_id"),
                    "depends_on": item.get("depends_on", []),
                    "duration_days": item.get("duration_days"),
                    "duration_source": item.get("duration_source"),
                    "earliest_start": item.get("earliest_start"),
                    "earliest_finish": item.get("earliest_finish"),
                    "total_float": item.get("total_float"),
                    "is_critical": item.get("is_critical"),
                }
                for item in schedule.get("activities", [])
            ],
            "scheduling_warnings": schedule.get("scheduling_warnings", []),
        }

    def _comparison_context(self, result: dict[str, Any]) -> dict[str, Any]:
        projects: list[dict[str, Any]] = []
        for project_id in self._project_ids(result):
            context = self._project_context(result, project_id)
            if context:
                projects.append(context)
        return {
            "projects": sorted(
                projects,
                key=lambda item: (
                    -item["delayed_parcels"],
                    -(item["predicted_delay_days_total"] or 0),
                    item["project_id"],
                ),
            )
        }

    def retrieve(self, question: str, result: dict[str, Any], prior_turns: list[ChatTurn] | None = None) -> tuple[ChatIntent, dict[str, Any], list[str], list[str]]:
        intent = self.detect_intent(question)
        referenced_projects, referenced_parcels = self._extract_references(question, result)

        # Follow-up support: use the latest referenced entity when the question
        # omits it, but never guess an entity for a first question.
        if prior_turns and not referenced_projects and not referenced_parcels:
            latest = prior_turns[-1]
            referenced_projects = latest.referenced_projects.copy()
            referenced_parcels = latest.referenced_parcels.copy()

        if intent == "dataset_information":
            return intent, self._dataset_context(result), referenced_projects, referenced_parcels
        if intent == "project_comparison":
            return intent, self._comparison_context(result), referenced_projects, referenced_parcels
        if referenced_parcels:
            context = self._parcel_context(result, referenced_parcels[0])
            if context is None:
                return intent, {"missing_parcel": referenced_parcels[0]}, referenced_projects, referenced_parcels
            if intent in {"delay_analysis", "recommendations"}:
                parcel = result["parcels"][referenced_parcels[0]]
                phase2 = self.analysis_service.analyze_parcel(parcel).model_dump()
                return intent, {"parcel": context, "analysis": phase2}, referenced_projects, referenced_parcels
            return intent, {"parcel": context}, referenced_projects, referenced_parcels
        if referenced_projects:
            context = self._project_context(result, referenced_projects[0])
            return intent, context or {"missing_project": referenced_projects[0]}, referenced_projects, referenced_parcels
        if intent in {"scheduling", "critical_path"}:
            return intent, {"scheduling_available": False}, referenced_projects, referenced_parcels
        if intent in {"project_information", "delay_analysis", "recommendations", "parcel_information"}:
            return intent, {"reference_required": True}, referenced_projects, referenced_parcels
        return intent, {}, referenced_projects, referenced_parcels

    @staticmethod
    def _deterministic_answer(intent: ChatIntent, context: dict[str, Any]) -> str:
        if intent == "dataset_information":
            return (
                f"The dataset contains {context['total_projects']} project(s), "
                f"{context['total_affected_parcels']} unique affected parcel(s), and "
                f"{context['total_landowners']} unique landowner(s). "
                f"It contains {context['delayed_parcels']} delayed parcel(s) and "
                f"{context['non_delayed_parcels']} non-delayed parcel(s)."
            )
        if intent == "project_comparison":
            projects = context.get("projects", [])
            if not projects:
                return "No project comparison is available because no processed project data exists."
            ranking = "; ".join(
                f"{item['project_id']}: {item['delayed_parcels']} delayed parcel(s), "
                f"{item['predicted_delay_days_total'] if item['predicted_delay_days_total'] is not None else 'no'} total supplied delay day(s)"
                for item in projects
            )
            return f"Using unique parcel-level ML data, the project comparison is: {ranking}. This ranking is an indicator based on supplied predictions, not confirmed outcomes."
        if "missing_parcel" in context:
            return f"Parcel {context['missing_parcel']} is not available in the processed dataset."
        if "missing_project" in context:
            return f"Project {context['missing_project']} is not available in the processed dataset."
        if context.get("reference_required"):
            return "Please provide a project ID or parcel ID so I can retrieve the relevant processed data."
        if intent in {"parcel_information", "delay_analysis", "recommendations"} and context.get("parcel"):
            parcel = context["parcel"]
            if intent == "parcel_information":
                return (
                    f"Parcel {parcel['parcel_id']} belongs to project {parcel.get('project_id') or 'unknown'}. "
                    f"It has {parcel['landowner_count']} unique landowner(s), is {'delayed' if parcel['is_delayed'] else 'not predicted delayed'}, "
                    f"and has a supplied ML delay of {parcel['predicted_delay_days'] if parcel['predicted_delay_days'] is not None else 'not available'} day(s). "
                    f"ML reason(s): {', '.join(parcel['ml_delay_reasons']) if parcel['ml_delay_reasons'] else 'none supplied'}."
                )
            analysis = context.get("analysis", {})
            if intent == "delay_analysis":
                return analysis.get("ai_explanation", "No delay analysis is available for this parcel.")
            recommendations = analysis.get("recommendations", [])
            if not recommendations:
                return f"No recommendations were generated because parcel {parcel['parcel_id']} has no predicted delay."
            return "Recommendations for parcel {}: {}".format(
                parcel["parcel_id"],
                "; ".join(f"{item['action']} (department: {item['suggested_department']}, priority: {item['priority']})" for item in recommendations),
            )
        if context.get("project_id"):
            if intent in {"scheduling", "critical_path"} and not context["scheduling_available"]:
                return f"No calculated scheduling result is available for project {context['project_id']}. Dependencies must be supplied and the schedule calculated first."
            if intent == "scheduling":
                schedule = context["schedule"]
                return (
                    f"Project {context['project_id']} has an estimated land-acquisition duration of "
                    f"{schedule['total_estimated_acquisition_duration_days']} day(s). "
                    f"Activities that can proceed simultaneously: {schedule['activities_that_can_proceed_simultaneously'] or 'none identified'}."
                )
            if intent == "critical_path":
                schedule = context["schedule"]
                return f"The critical path for project {context['project_id']} is {' → '.join(schedule['critical_path']) or 'not available'} and has a duration of {schedule['critical_path_duration_days']} day(s)."
            return (
                f"Project {context['project_id']} has {context['unique_parcels']} unique parcel(s), "
                f"{context['delayed_parcels']} delayed parcel(s), and {context['non_delayed_parcels']} non-delayed parcel(s)."
            )
        if intent in {"scheduling", "critical_path"}:
            return "No scheduling result is available. Provide a project ID after supplying and calculating its dependency schedule."
        return "I could not identify a supported data question. Ask about the dataset, a parcel, delay analysis, recommendations, scheduling, the critical path, or project comparison."

    def answer(self, question: str, result: dict[str, Any], conversation_id: str | None = None) -> ChatTurn:
        conversation = self.conversations.get(conversation_id) if conversation_id else None
        prior_turns = conversation["messages"] if conversation else []
        intent, context, projects, parcels = self.retrieve(question, result, prior_turns)
        response_source = "deterministic_fallback"
        answer = self._deterministic_answer(intent, context)
        try:
            # Numerical and structural answers remain deterministic. The optional
            # provider is only used for grounded delay explanation phrasing.
            if intent == "delay_analysis" and context.get("parcel") and context.get("analysis"):
                answer = self.chat_provider.answer(question, {
                    "primary_parcel": context["parcel"]["parcel_id"],
                    "primary_project": context["parcel"].get("project_id"),
                    "predicted_delay_days": context["parcel"].get("predicted_delay_days"),
                    "ml_delay_reasons": context["parcel"].get("ml_delay_reasons", []),
                })
                response_source = "llm"
        except Exception:
            response_source = "deterministic_fallback"
        now = datetime.now(timezone.utc)
        return ChatTurn(
            user_question=question,
            assistant_response=answer,
            detected_intent=intent,
            referenced_projects=projects,
            referenced_parcels=parcels,
            supporting_data=context,
            timestamp=now,
            response_source=response_source,
        )
