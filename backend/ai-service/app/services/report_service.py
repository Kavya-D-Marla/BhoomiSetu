"""Grounded report data assembly for PDF and Excel exports."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from ..schemas.report_schema import ReportRequest
from .analysis_service import DelayAnalysisService


class ReportNotFoundError(ValueError):
    """Requested project or parcel does not exist."""


class ReportService:
    """Reuse Phase 1–3 data and produce a privacy-aware report model."""

    def __init__(self, dataset_store):
        self.dataset_store = dataset_store
        self.analysis_service = DelayAnalysisService()

    def _require_dataset(self) -> dict[str, Any]:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise ReportNotFoundError("No dataset has been uploaded yet.")
        return self.dataset_store.data

    @staticmethod
    def _allow_contacts(request: ReportRequest) -> bool:
        return request.include_contact_details and request.contact_authorized

    @staticmethod
    def _landowner_row(record: dict[str, Any], include_contacts: bool) -> dict[str, Any]:
        row = {
            "landowner_id": record.get("landowner_id"),
            "landowner_name": record.get("landowner_name"),
            "owner_sequence_in_parcel": record.get("owner_sequence_in_parcel"),
        }
        if include_contacts:
            row.update({
                "phone_number": record.get("phone_number"),
                "email": record.get("email"),
                "address": record.get("address"),
            })
        return row

    def _parcel_analysis(self, parcel: dict[str, Any]) -> dict[str, Any]:
        return self.analysis_service.analyze_parcel(parcel).model_dump(mode="json")

    def _schedule(self, project_id: str) -> dict[str, Any] | None:
        stored = self.dataset_store.scheduling_results.get(project_id)
        if stored is None:
            return None
        return {
            "total_estimated_acquisition_duration_days": stored.get("total_estimated_acquisition_duration_days"),
            "activity_count": stored.get("activity_count", len(stored.get("activities", []))),
            "critical_path": stored.get("critical_path", []),
            "critical_path_duration_days": stored.get("critical_path_duration_days"),
            "activities_that_can_proceed_simultaneously": stored.get("activities_that_can_proceed_simultaneously", []),
            "dependency_relationships": stored.get("dependency_relationships", {}),
            "activities": stored.get("activities", []),
            "scheduling_warnings": stored.get("scheduling_warnings", []),
            "scope_statement": stored.get("scope_statement"),
        }

    def project_report(self, project_id: str, request: ReportRequest) -> dict[str, Any]:
        result = self._require_dataset()
        project = result.get("projects", {}).get(project_id)
        if project is None:
            raise ReportNotFoundError(f"Project '{project_id}' was not found.")

        parcels = [
            parcel for parcel in result.get("parcels", {}).values()
            if parcel.get("project_id") == project_id
        ]
        analyses = [self._parcel_analysis(parcel) for parcel in parcels]
        delayed = [analysis for analysis in analyses if analysis["is_delayed"]]
        recommendations = [item for analysis in delayed for item in analysis["recommendations"]]
        parcel_rows = []
        landowner_rows = []
        for parcel, analysis in zip(parcels, analyses):
            parcel_rows.append({
                "project_id": project_id,
                "parcel_id": parcel["parcel_id"],
                "landowner_count": analysis["landowner_count"],
                "is_delayed": analysis["is_delayed"],
                "predicted_delay_days": analysis["predicted_delay_days"],
                "ml_delay_reasons": " | ".join(analysis["ml_delay_reasons"]),
                "prediction_consistency": analysis["prediction_consistency"],
                "ai_explanation": analysis["ai_explanation"],
            })
            for record in parcel.get("records", []):
                row = self._landowner_row(record, self._allow_contacts(request))
                row.update({"project_id": project_id, "parcel_id": parcel["parcel_id"]})
                landowner_rows.append(row)

        reason_distribution: dict[str, int] = {}
        for analysis in delayed:
            for reason in analysis["ml_delay_reasons"]:
                reason_distribution[reason] = reason_distribution.get(reason, 0) + 1

        return {
            "report_type": "project",
            "generated_at": datetime.now(timezone.utc),
            "project_id": project_id,
            "contact_details_included": self._allow_contacts(request),
            "summary": {
                "total_unique_parcels": len(parcels),
                "total_landowners": len({record["landowner_id"] for parcel in parcels for record in parcel.get("records", [])}),
                "delayed_parcels": len(delayed),
                "non_delayed_parcels": len(parcels) - len(delayed),
                "delay_reason_distribution": reason_distribution,
            },
            "parcels": parcel_rows,
            "landowners": landowner_rows,
            "delay_analysis": analyses,
            "recommendations": recommendations,
            "scheduling": self._schedule(project_id),
        }

    def parcel_report(self, parcel_id: str, request: ReportRequest) -> dict[str, Any]:
        result = self._require_dataset()
        parcel = result.get("parcels", {}).get(parcel_id)
        if parcel is None:
            raise ReportNotFoundError(f"Parcel '{parcel_id}' was not found.")
        project_id = parcel.get("project_id")
        analysis = self._parcel_analysis(parcel)
        landowners = [
            {
                **self._landowner_row(record, self._allow_contacts(request)),
                "project_id": project_id,
                "parcel_id": parcel_id,
            }
            for record in parcel.get("records", [])
        ]
        unique_landowners = list({row["landowner_id"]: row for row in landowners}.values())
        schedule = self._schedule(project_id) if project_id else None
        return {
            "report_type": "parcel",
            "generated_at": datetime.now(timezone.utc),
            "project_id": project_id,
            "parcel_id": parcel_id,
            "contact_details_included": self._allow_contacts(request),
            "summary": {
                "landowner_count": len(unique_landowners),
                "is_delayed": analysis["is_delayed"],
                "predicted_delay_days": analysis["predicted_delay_days"],
                "ml_delay_reasons": analysis["ml_delay_reasons"],
                "prediction_consistency": analysis["prediction_consistency"],
            },
            "parcels": [{
                "project_id": project_id,
                "parcel_id": parcel_id,
                "landowner_count": len(unique_landowners),
                "is_delayed": analysis["is_delayed"],
                "predicted_delay_days": analysis["predicted_delay_days"],
                "ml_delay_reasons": " | ".join(analysis["ml_delay_reasons"]),
                "prediction_consistency": analysis["prediction_consistency"],
                "ai_explanation": analysis["ai_explanation"],
            }],
            "landowners": unique_landowners,
            "delay_analysis": [analysis],
            "recommendations": analysis["recommendations"],
            "scheduling": schedule,
        }
