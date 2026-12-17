"""Pydantic schemas for Phase 3 dependency scheduling and CPM results."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


DurationSource = Literal["officer_supplied", "ml_parcel_prediction"]


class DependencyActivityInput(BaseModel):
    """Officer/project-planning activity input.

    ``duration_days`` may be omitted only when ``parcel_id`` identifies a
    consistent ML parcel prediction. It is never silently treated as zero.
    """

    model_config = ConfigDict(extra="forbid")

    activity_id: str = Field(min_length=1)
    parcel_id: str | None = None
    activity_name: str = Field(min_length=1)
    duration_days: float | None = Field(default=None, ge=0)
    depends_on: list[str] = Field(default_factory=list)

    @field_validator("activity_id", "activity_name", "parcel_id")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value

    @field_validator("depends_on")
    @classmethod
    def normalize_predecessors(cls, value: list[str]) -> list[str]:
        normalized: list[str] = []
        seen: set[str] = set()
        for predecessor in value:
            item = predecessor.strip()
            if item and item not in seen:
                normalized.append(item)
                seen.add(item)
        return normalized


class DependencyScheduleInput(BaseModel):
    """Complete dependency definition for one project.

    POSTing this object replaces the project's current dependency definition;
    this makes updates atomic and avoids partially applied dependency graphs.
    """

    model_config = ConfigDict(extra="forbid")

    project_id: str = Field(min_length=1)
    activities: list[DependencyActivityInput] = Field(min_length=1)

    @field_validator("project_id")
    @classmethod
    def strip_project_id(cls, value: str) -> str:
        return value.strip()


class SchedulingWarning(BaseModel):
    type: str
    message: str
    activity_id: str | None = None
    parcel_id: str | None = None
    details: dict[str, Any] | None = None


class NormalizedActivity(BaseModel):
    """Activity after duration resolution and validation."""

    activity_id: str
    parcel_id: str | None = None
    activity_name: str
    duration_days: float
    duration_source: DurationSource
    ml_predicted_delay_days: float | None = None
    depends_on: list[str] = Field(default_factory=list)
    scheduling_warnings: list[SchedulingWarning] = Field(default_factory=list)


class ActivitySchedule(BaseModel):
    activity_id: str
    parcel_id: str | None = None
    activity_name: str
    duration_days: float
    duration_source: DurationSource
    ml_predicted_delay_days: float | None = None
    depends_on: list[str] = Field(default_factory=list)
    earliest_start: float
    earliest_finish: float
    latest_start: float
    latest_finish: float
    total_float: float
    is_critical: bool
    scheduling_warnings: list[SchedulingWarning] = Field(default_factory=list)


class ScheduleResult(BaseModel):
    project_id: str
    total_estimated_acquisition_duration_days: float
    activity_count: int
    critical_path: list[str] = Field(default_factory=list)
    critical_path_duration_days: float
    activities_that_can_proceed_simultaneously: list[list[str]] = Field(default_factory=list)
    activities: list[ActivitySchedule] = Field(default_factory=list)
    dependency_relationships: dict[str, list[str]] = Field(default_factory=dict)
    scheduling_warnings: list[SchedulingWarning] = Field(default_factory=list)
    scope_statement: str = (
        "This is an estimated land-acquisition schedule based only on the supplied "
        "activities, durations, and dependencies; it is not a highway construction completion estimate."
    )


class DependencyResponse(BaseModel):
    success: bool
    project_id: str
    activities: list[NormalizedActivity] = Field(default_factory=list)
    scheduling_warnings: list[SchedulingWarning] = Field(default_factory=list)
    message: str | None = None


class ScheduleResponse(BaseModel):
    success: bool
    project_id: str
    result: ScheduleResult | None = None
    scheduling_warnings: list[SchedulingWarning] = Field(default_factory=list)
    message: str | None = None


class CriticalPathResponse(BaseModel):
    success: bool
    project_id: str
    critical_path: list[str] = Field(default_factory=list)
    critical_path_duration_days: float | None = None
    total_estimated_acquisition_duration_days: float | None = None
    message: str | None = None
