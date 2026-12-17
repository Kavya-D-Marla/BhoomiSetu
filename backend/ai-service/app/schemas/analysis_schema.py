"""Pydantic schemas for Phase 2 delay analysis and recommendations."""

from typing import Any, Literal
from pydantic import BaseModel, Field


Priority = Literal["high", "medium", "low"]
AnalysisSource = Literal["llm", "deterministic_fallback"]


class Recommendation(BaseModel):
    """A suggested human-review action derived from an ML-provided reason."""

    issue: str
    action: str
    explanation: str
    suggested_department: str
    priority: Priority
    source: Literal["rule_based_ai"] = "rule_based_ai"
    human_approval_required: bool = True


class ParcelAnalysis(BaseModel):
    """AI explanation of one unique parcel-level ML prediction."""

    parcel_id: str
    project_id: str | None = None
    predicted_delay_days: float | None = None
    predicted_delay_values: list[float] = Field(default_factory=list)
    prediction_consistency: Literal["consistent", "inconsistent", "not_available"]
    ml_delay_reasons: list[str] = Field(default_factory=list)
    is_delayed: bool
    ai_explanation: str
    recommendations: list[Recommendation] = Field(default_factory=list)
    priority: Priority | None = None
    suggested_department: str | None = None
    analysis_source: AnalysisSource
    data_quality_warnings: list[str] = Field(default_factory=list)
    landowner_count: int = 0


class ParcelAnalysisResponse(BaseModel):
    success: bool
    analysis: ParcelAnalysis | None = None
    message: str | None = None


class ProjectAnalysis(BaseModel):
    """Project-level aggregation over unique parcels."""

    project_id: str
    total_unique_parcels: int
    delayed_unique_parcels: int
    non_delayed_unique_parcels: int
    total_owner_parcel_records: int
    total_predicted_delay_days: float | None = None
    delay_reason_distribution: dict[str, int] = Field(default_factory=dict)
    ai_summary: str
    analysis_source: AnalysisSource
    parcel_analyses: list[ParcelAnalysis] = Field(default_factory=list)
    recommendations: list[Recommendation] = Field(default_factory=list)


class ProjectAnalysisResponse(BaseModel):
    success: bool
    analysis: ProjectAnalysis | None = None
    message: str | None = None


class DelayedParcelsResponse(BaseModel):
    success: bool
    delayed_parcels: list[ParcelAnalysis] = Field(default_factory=list)
    count: int = 0
    message: str | None = None


class RecommendationsResponse(BaseModel):
    success: bool
    parcel_id: str | None = None
    project_id: str | None = None
    recommendations: list[Recommendation] = Field(default_factory=list)
    priority: Priority | None = None
    suggested_department: str | None = None
    message: str | None = None
