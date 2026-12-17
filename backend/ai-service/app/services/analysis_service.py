"""Deterministic Phase 2 delay analysis and recommendation engine."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from ..schemas.analysis_schema import (
    ParcelAnalysis,
    Priority,
    ProjectAnalysis,
    Recommendation,
)
from .llm_provider import ExplanationProvider


# Match issue wording conservatively.  These rules suggest administrative review;
# they do not assert that a legal or factual issue has been proven.
_REASON_RULES: tuple[tuple[tuple[str, ...], dict[str, str]], ...] = (
    (("compensation", "valuation", "payment", "award", "market value"), {
        "issue": "Compensation or valuation concern",
        "action": "Review the compensation and valuation status with the authorized officer.",
        "explanation": "The ML reason refers to compensation or valuation; an authorized officer should verify the current records and pending review status.",
        "department": "Compensation and Valuation",
        "priority": "high",
    }),
    (("ownership", "title", "mutation", "land record", "record issue", "owner"), {
        "issue": "Ownership record concern",
        "action": "Verify the ownership details and supporting land records with the authorized officer.",
        "explanation": "The ML reason refers to ownership or land records; verification is suggested before further administrative action.",
        "department": "Land Records and Legal",
        "priority": "high",
    }),
    (("objection", "objections", "section 15", "pending objection"), {
        "issue": "Pending objection",
        "action": "Review and address the outstanding objection through the applicable administrative process.",
        "explanation": "The ML reason indicates an objection; the responsible officer should review its current status and next procedural step.",
        "department": "Land Acquisition and Grievance",
        "priority": "high",
    }),
    (("court", "litigation", "legal stay", "stay order", "judicial"), {
        "issue": "Pending legal or court matter",
        "action": "Refer the matter to the appropriate legal authority for status review.",
        "explanation": "The ML reason refers to a legal or court matter; legal review is suggested without assuming an outcome or resolution.",
        "department": "Legal Authority",
        "priority": "high",
    }),
    (("survey", "boundary", "measurement", "demarcation"), {
        "issue": "Survey or boundary concern",
        "action": "Coordinate a review with the survey team and verify the relevant survey records.",
        "explanation": "The ML reason refers to survey or boundary information; coordination may help verify the records needed for review.",
        "department": "Survey and Land Records",
        "priority": "medium",
    }),
    (("consent", "notice", "documentation", "document"), {
        "issue": "Administrative documentation concern",
        "action": "Review the relevant notices and supporting documentation with the authorized officer.",
        "explanation": "The ML reason refers to administrative documentation; the responsible officer should verify completeness and current status.",
        "department": "Land Acquisition Administration",
        "priority": "medium",
    }),
)

_PRIORITY_ORDER: dict[Priority, int] = {"low": 1, "medium": 2, "high": 3}


def _priority_max(values: Iterable[Priority]) -> Priority | None:
    values = list(values)
    return max(values, key=lambda value: _PRIORITY_ORDER[value]) if values else None


def _unique_reasons(reasons: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for raw_reason in reasons:
        reason = str(raw_reason).strip()
        if reason and reason.casefold() not in seen:
            seen.add(reason.casefold())
            result.append(reason)
    return result


def _rule_for_reason(reason: str) -> dict[str, str]:
    lowered = reason.casefold()
    for keywords, rule in _REASON_RULES:
        if any(keyword in lowered for keyword in keywords):
            return rule
    return {
        "issue": "ML-identified delay reason",
        "action": "Review the ML-identified issue with the responsible project officer and confirm the appropriate next step.",
        "explanation": "The ML reason was supplied by the prediction dataset but does not map to a more specific standard action; human review is required.",
        "department": "Project Land Acquisition Officer",
        "priority": "medium",
    }


def _recommendations(reasons: list[str]) -> list[Recommendation]:
    recommendations: list[Recommendation] = []
    seen_issue: set[str] = set()
    for reason in reasons:
        rule = _rule_for_reason(reason)
        issue_key = rule["issue"].casefold()
        if issue_key in seen_issue:
            continue
        seen_issue.add(issue_key)
        recommendations.append(
            Recommendation(
                issue=rule["issue"],
                action=rule["action"],
                explanation=f"Based on ML reason '{reason}': {rule['explanation']}",
                suggested_department=rule["department"],
                priority=rule["priority"],
            )
        )
    return recommendations


def _prediction_consistency(parcel: dict[str, Any]) -> str:
    if not parcel.get("delay_values"):
        return "not_available"
    return "inconsistent" if parcel.get("inconsistent") else "consistent"


def _data_quality_warnings(parcel: dict[str, Any]) -> list[str]:
    warnings: list[str] = []
    if parcel.get("inconsistent"):
        warnings.append("Owner rows for this parcel contain inconsistent ML delay predictions.")
    if parcel.get("is_delayed") and parcel.get("delay_days") is None:
        warnings.append("The parcel has an ML-provided reason but no single usable delay duration.")
    if not parcel.get("reasons") and parcel.get("is_delayed"):
        warnings.append("The parcel is marked delayed but has no usable reason text.")
    return warnings


def _fallback_explanation(parcel: dict[str, Any], reasons: list[str]) -> str:
    parcel_id = parcel["parcel_id"]
    days = parcel.get("delay_days")
    if not parcel.get("is_delayed"):
        return f"The ML dataset does not identify a predicted delay for parcel {parcel_id}. No delay reason was supplied."
    reason_text = ", ".join(reasons) if reasons else "no usable reason text"
    duration = f"{days:g} day(s)" if days is not None else "an unspecified duration"
    consistency = " The owner-level predictions are inconsistent and require review." if parcel.get("inconsistent") else ""
    return (
        f"The ML dataset predicts a delay of {duration} for parcel {parcel_id}, "
        f"with the following reason(s): {reason_text}. This is an explanation of the supplied ML prediction, not a new prediction or a finding that the issue is resolved.{consistency}"
    )


class DelayAnalysisService:
    """Build parcel/project analysis from the existing normalized dataset."""

    def __init__(self, explanation_provider: ExplanationProvider | None = None) -> None:
        self.explanation_provider = explanation_provider

    def analyze_parcel(self, parcel: dict[str, Any]) -> ParcelAnalysis:
        reasons = sorted(_unique_reasons(parcel.get("reasons", [])), key=str.casefold)
        recommendations = _recommendations(reasons) if parcel.get("is_delayed") else []
        priority = _priority_max([item.priority for item in recommendations])
        departments = list(dict.fromkeys(item.suggested_department for item in recommendations))
        source = "deterministic_fallback"
        explanation = _fallback_explanation(parcel, reasons)

        if parcel.get("is_delayed") and self.explanation_provider is not None:
            try:
                explanation = self.explanation_provider.explain_delay(
                    parcel_id=parcel["parcel_id"],
                    project_id=parcel.get("project_id"),
                    delay_days=parcel.get("delay_days"),
                    reasons=reasons,
                )
                source = "llm"
            except Exception:
                # LLM availability must never make an otherwise valid analysis fail.
                source = "deterministic_fallback"

        delay_values = sorted(float(value) for value in parcel.get("delay_values", set()))
        return ParcelAnalysis(
            parcel_id=parcel["parcel_id"],
            project_id=parcel.get("project_id"),
            predicted_delay_days=parcel.get("delay_days"),
            predicted_delay_values=delay_values,
            prediction_consistency=_prediction_consistency(parcel),
            ml_delay_reasons=reasons,
            is_delayed=bool(parcel.get("is_delayed")),
            ai_explanation=explanation,
            recommendations=recommendations,
            priority=priority,
            suggested_department=", ".join(departments) if departments else None,
            analysis_source=source,
            data_quality_warnings=_data_quality_warnings(parcel),
            landowner_count=len(set(parcel.get("landowner_ids", []))),
        )

    def analyze_project(self, result: dict[str, Any], project_id: str) -> ProjectAnalysis | None:
        project = result.get("projects", {}).get(project_id)
        if project is None:
            return None
        parcels = [
            parcel for parcel in result.get("parcels", {}).values()
            if parcel.get("project_id") == project_id
        ]
        analyses = [self.analyze_parcel(parcel) for parcel in parcels]
        delayed = [item for item in analyses if item.is_delayed]
        recommendations = [recommendation for item in delayed for recommendation in item.recommendations]
        reason_distribution: dict[str, int] = {}
        for item in delayed:
            for reason in item.ml_delay_reasons:
                reason_distribution[reason] = reason_distribution.get(reason, 0) + 1
        delay_values = [item.predicted_delay_days for item in delayed if item.predicted_delay_days is not None]
        reason_summary = "; ".join(f"{reason} ({count} parcel(s))" for reason, count in sorted(reason_distribution.items()))
        summary = (
            f"Project {project_id} has {len(delayed)} delayed unique parcel(s) out of {len(analyses)}."
            + (f" ML-provided reasons by parcel: {reason_summary}." if reason_summary else "")
            + " Recommendations are advisory and require review by the responsible officers."
        )
        return ProjectAnalysis(
            project_id=project_id,
            total_unique_parcels=len(analyses),
            delayed_unique_parcels=len(delayed),
            non_delayed_unique_parcels=len(analyses) - len(delayed),
            total_owner_parcel_records=project.get("total_owner_parcel_records", 0),
            total_predicted_delay_days=sum(delay_values) if delay_values else None,
            delay_reason_distribution=reason_distribution,
            ai_summary=summary,
            analysis_source="llm" if any(item.analysis_source == "llm" for item in analyses) else "deterministic_fallback",
            parcel_analyses=analyses,
            recommendations=recommendations,
        )

    def analyze_delayed_parcels(self, result: dict[str, Any]) -> list[ParcelAnalysis]:
        return [
            self.analyze_parcel(parcel)
            for parcel in result.get("parcels", {}).values()
            if parcel.get("is_delayed")
        ]
