"""Dependency validation and Critical Path Method scheduling engine."""

from __future__ import annotations

from collections import defaultdict, deque
from typing import Any

from ..schemas.scheduling_schema import (
    ActivitySchedule,
    DependencyActivityInput,
    NormalizedActivity,
    ScheduleResult,
    SchedulingWarning,
)


_EPSILON = 1e-9


class ScheduleValidationError(ValueError):
    """Raised when a project dependency graph cannot be scheduled."""

    def __init__(self, warnings: list[SchedulingWarning]):
        self.warnings = warnings
        super().__init__("Schedule dependency validation failed")


def _warning(
    warning_type: str,
    message: str,
    *,
    activity_id: str | None = None,
    parcel_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> SchedulingWarning:
    return SchedulingWarning(
        type=warning_type,
        message=message,
        activity_id=activity_id,
        parcel_id=parcel_id,
        details=details,
    )


def _parcel_prediction_index(result: dict[str, Any], project_id: str) -> dict[str, dict[str, Any]]:
    """Return unique parcel predictions for one project from Phase 1 groups."""
    return {
        parcel_id: parcel
        for parcel_id, parcel in result.get("parcels", {}).items()
        if parcel.get("project_id") == project_id
    }


def _resolve_duration(
    activity: DependencyActivityInput,
    parcel_predictions: dict[str, dict[str, Any]],
) -> tuple[float | None, str | None, float | None, list[SchedulingWarning]]:
    warnings: list[SchedulingWarning] = []
    parcel = parcel_predictions.get(activity.parcel_id) if activity.parcel_id else None

    if activity.duration_days is not None:
        if parcel is not None and parcel.get("inconsistent"):
            warnings.append(_warning(
                "inconsistent_ml_parcel_prediction",
                "The linked parcel has inconsistent owner-level ML delay predictions; the officer-supplied activity duration was used.",
                activity_id=activity.activity_id,
                parcel_id=activity.parcel_id,
            ))
        return float(activity.duration_days), "officer_supplied", (
            float(parcel["delay_days"]) if parcel and parcel.get("delay_days") is not None else None
        ), warnings

    if parcel is None:
        warnings.append(_warning(
            "missing_duration",
            "duration_days is required when the activity is not linked to a parcel with a usable ML delay prediction.",
            activity_id=activity.activity_id,
            parcel_id=activity.parcel_id,
        ))
        return None, None, None, warnings

    if parcel.get("inconsistent"):
        warnings.append(_warning(
            "inconsistent_ml_parcel_prediction",
            "The linked parcel has inconsistent owner-level ML delay predictions; supply an explicit activity duration.",
            activity_id=activity.activity_id,
            parcel_id=activity.parcel_id,
        ))
        return None, None, None, warnings

    if parcel.get("delay_days") is None:
        warnings.append(_warning(
            "missing_ml_delay",
            "The linked parcel has no usable ML delay duration; supply an explicit activity duration.",
            activity_id=activity.activity_id,
            parcel_id=activity.parcel_id,
        ))
        return None, None, None, warnings

    return float(parcel["delay_days"]), "ml_parcel_prediction", float(parcel["delay_days"]), warnings


def normalize_activities(
    project_id: str,
    activities: list[DependencyActivityInput],
    dataset_result: dict[str, Any],
) -> tuple[list[NormalizedActivity], list[SchedulingWarning]]:
    """Resolve durations without changing the original ML dataset."""
    warnings: list[SchedulingWarning] = []
    normalized: list[NormalizedActivity] = []
    seen_ids: set[str] = set()
    parcel_predictions = _parcel_prediction_index(dataset_result, project_id)

    for activity in activities:
        if activity.activity_id in seen_ids:
            warnings.append(_warning(
                "duplicate_activity_id",
                f"Activity ID '{activity.activity_id}' is duplicated.",
                activity_id=activity.activity_id,
            ))
            continue
        seen_ids.add(activity.activity_id)
        duration, source, ml_delay, activity_warnings = _resolve_duration(activity, parcel_predictions)
        warnings.extend(activity_warnings)
        if duration is None or source is None:
            continue
        normalized.append(NormalizedActivity(
            activity_id=activity.activity_id,
            parcel_id=activity.parcel_id,
            activity_name=activity.activity_name,
            duration_days=duration,
            duration_source=source,
            ml_predicted_delay_days=ml_delay,
            depends_on=activity.depends_on,
            scheduling_warnings=activity_warnings,
        ))

    if len(normalized) != len(activities):
        raise ScheduleValidationError(warnings)
    return normalized, warnings


def topological_sort(activities: list[NormalizedActivity]) -> list[str]:
    ids = {activity.activity_id for activity in activities}
    warnings: list[SchedulingWarning] = []
    indegree = {activity.activity_id: 0 for activity in activities}
    successors: dict[str, list[str]] = defaultdict(list)

    for activity in activities:
        for predecessor in activity.depends_on:
            if predecessor not in ids:
                warnings.append(_warning(
                    "missing_predecessor",
                    f"Activity '{activity.activity_id}' depends on missing predecessor '{predecessor}'.",
                    activity_id=activity.activity_id,
                    details={"predecessor_id": predecessor},
                ))
            else:
                indegree[activity.activity_id] += 1
                successors[predecessor].append(activity.activity_id)

    if warnings:
        raise ScheduleValidationError(warnings)

    ready = deque(sorted(activity_id for activity_id, degree in indegree.items() if degree == 0))
    order: list[str] = []
    while ready:
        activity_id = ready.popleft()
        order.append(activity_id)
        for successor in sorted(successors[activity_id]):
            indegree[successor] -= 1
            if indegree[successor] == 0:
                ready.append(successor)

    if len(order) != len(activities):
        cycle_nodes = sorted(activity_id for activity_id, degree in indegree.items() if degree > 0)
        raise ScheduleValidationError([_warning(
            "circular_dependency",
            "Circular dependency detected; the project schedule cannot be calculated.",
            details={"activity_ids": cycle_nodes},
        )])
    return order


def _critical_path(order: list[str], schedules: dict[str, ActivitySchedule]) -> list[str]:
    if not order:
        return []
    final_activities = [activity_id for activity_id in order if schedules[activity_id].total_float <= _EPSILON]
    if not final_activities:
        return []

    # Select the zero-float terminal activity with the greatest finish and walk
    # through zero-float predecessors. This yields one valid critical path when
    # several equal critical paths exist; all critical activities remain flagged.
    current = max(final_activities, key=lambda activity_id: schedules[activity_id].earliest_finish)
    path: list[str] = []
    while current:
        path.append(current)
        predecessors = [
            predecessor
            for predecessor in schedules[current].depends_on
            if schedules[predecessor].total_float <= _EPSILON
            and abs(schedules[predecessor].earliest_finish - schedules[current].earliest_start) <= _EPSILON
        ]
        current = max(predecessors, key=lambda activity_id: schedules[activity_id].earliest_finish) if predecessors else ""
    return list(reversed(path))


def calculate_schedule(
    project_id: str,
    activities: list[NormalizedActivity | DependencyActivityInput],
) -> ScheduleResult:
    """Calculate CPM early/late dates, float, and critical path.

    The public engine accepts normalized activities from the API and also
    accepts explicit-duration dependency inputs for direct library use/tests.
    A direct activity duration is always treated as officer-supplied.
    """
    normalized_activities = [
        activity if isinstance(activity, NormalizedActivity) else NormalizedActivity(
            activity_id=activity.activity_id,
            parcel_id=activity.parcel_id,
            activity_name=activity.activity_name,
            duration_days=float(activity.duration_days or 0),
            duration_source="officer_supplied",
            depends_on=activity.depends_on,
        )
        for activity in activities
    ]
    order = topological_sort(normalized_activities)
    by_id = {activity.activity_id: activity for activity in normalized_activities}
    successors: dict[str, list[str]] = defaultdict(list)
    earliest_start: dict[str, float] = {}
    earliest_finish: dict[str, float] = {}

    for activity_id in order:
        activity = by_id[activity_id]
        for predecessor in activity.depends_on:
            successors[predecessor].append(activity_id)
        earliest_start[activity_id] = max(
            (earliest_finish[predecessor] for predecessor in activity.depends_on),
            default=0.0,
        )
        earliest_finish[activity_id] = earliest_start[activity_id] + activity.duration_days

    total_duration = max(earliest_finish.values(), default=0.0)
    latest_finish: dict[str, float] = {}
    latest_start: dict[str, float] = {}
    for activity_id in reversed(order):
        activity = by_id[activity_id]
        latest_finish[activity_id] = min(
            (latest_start[successor] for successor in successors[activity_id]),
            default=total_duration,
        )
        latest_start[activity_id] = latest_finish[activity_id] - activity.duration_days

    schedules: dict[str, ActivitySchedule] = {}
    for activity_id in order:
        activity = by_id[activity_id]
        total_float = max(0.0, latest_start[activity_id] - earliest_start[activity_id])
        schedules[activity_id] = ActivitySchedule(
            activity_id=activity.activity_id,
            parcel_id=activity.parcel_id,
            activity_name=activity.activity_name,
            duration_days=activity.duration_days,
            duration_source=activity.duration_source,
            ml_predicted_delay_days=activity.ml_predicted_delay_days,
            depends_on=activity.depends_on,
            earliest_start=earliest_start[activity_id],
            earliest_finish=earliest_finish[activity_id],
            latest_start=latest_start[activity_id],
            latest_finish=latest_finish[activity_id],
            total_float=total_float,
            is_critical=total_float <= _EPSILON,
            scheduling_warnings=activity.scheduling_warnings,
        )

    critical_path = _critical_path(order, schedules)
    parallel_groups = _parallel_groups(order, schedules)
    relationships = {activity_id: by_id[activity_id].depends_on for activity_id in order}
    warnings = [warning for activity in normalized_activities for warning in activity.scheduling_warnings]
    return ScheduleResult(
        project_id=project_id,
        total_estimated_acquisition_duration_days=total_duration,
        activity_count=len(activities),
        critical_path=critical_path,
        critical_path_duration_days=total_duration,
        activities_that_can_proceed_simultaneously=parallel_groups,
        activities=[schedules[activity_id] for activity_id in order],
        dependency_relationships=relationships,
        scheduling_warnings=warnings,
    )


def _parallel_groups(order: list[str], schedules: dict[str, ActivitySchedule]) -> list[list[str]]:
    """Report same-start activities that are not dependency-related.

    A zero-duration predecessor and successor can share a timestamp, but they
    are still sequential by dependency and must not be presented as parallel.
    """
    ancestors: dict[str, set[str]] = {}

    def get_ancestors(activity_id: str) -> set[str]:
        if activity_id in ancestors:
            return ancestors[activity_id]
        result: set[str] = set()
        for predecessor in schedules[activity_id].depends_on:
            result.add(predecessor)
            result.update(get_ancestors(predecessor))
        ancestors[activity_id] = result
        return result

    for activity_id in order:
        get_ancestors(activity_id)

    groups: dict[float, list[str]] = defaultdict(list)
    for activity_id in order:
        groups[schedules[activity_id].earliest_start].append(activity_id)

    parallel_groups: list[list[str]] = []
    for _, activity_ids in sorted(groups.items()):
        independent = [
            activity_id
            for activity_id in activity_ids
            if not any(
                other != activity_id
                and (other in ancestors[activity_id] or activity_id in ancestors[other])
                for other in activity_ids
            )
        ]
        if len(independent) > 1:
            parallel_groups.append(sorted(independent))
    return parallel_groups
