"""Phase 3 dependency scheduling and Critical Path Method tests."""

from io import BytesIO

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.schemas.scheduling_schema import DependencyActivityInput, SchedulingWarning
from app.services.scheduling_service import (
    ScheduleValidationError,
    calculate_schedule,
    normalize_activities,
)


BASE_ROW = {
    "landowner_id": "owner-1",
    "parcel_id": "parcel-1",
    "project_id": "project-1",
    "landowner_name": "Owner One",
    "phone_number": None,
    "email": None,
    "address": None,
    "owner_sequence_in_parcel": 1,
    "reason": "Compensation dispute",
    "delay_time": 10,
}


def make_workbook(rows: list[dict]) -> bytes:
    output = BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        pd.DataFrame(rows).to_excel(writer, index=False, sheet_name="Landowner_Contacts")
    return output.getvalue()


def upload_dataset(api: TestClient, rows: list[dict]) -> None:
    response = api.post(
        "/api/ai/dataset/upload",
        files={
            "file": (
                "scheduling.xlsx",
                make_workbook(rows),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert response.status_code == 200
    assert response.json()["success"] is True


def new_client(rows: list[dict] | None = None) -> TestClient:
    main.data_store.clear_dataset()
    api = TestClient(app)
    upload_dataset(api, rows or [BASE_ROW])
    return api


def activity(
    activity_id: str,
    duration: float | None,
    depends_on: list[str] | None = None,
    parcel_id: str | None = None,
) -> DependencyActivityInput:
    return DependencyActivityInput(
        activity_id=activity_id,
        parcel_id=parcel_id,
        activity_name=activity_id,
        duration_days=duration,
        depends_on=depends_on or [],
    )


def test_sequential_activities_have_longest_path_duration():
    activities = [
        activity("A", 5),
        activity("B", 3, ["A"]),
        activity("C", 2, ["B"]),
    ]
    result = calculate_schedule("project-1", activities)

    assert result.total_estimated_acquisition_duration_days == 10
    assert result.critical_path == ["A", "B", "C"]
    assert result.critical_path_duration_days == 10
    assert [(item.activity_id, item.earliest_start, item.earliest_finish) for item in result.activities] == [
        ("A", 0, 5),
        ("B", 5, 8),
        ("C", 8, 10),
    ]
    assert all(item.is_critical for item in result.activities)


def test_independent_activities_proceed_in_parallel():
    result = calculate_schedule("project-1", [activity("A", 5), activity("B", 8)])

    assert result.total_estimated_acquisition_duration_days == 8
    assert result.critical_path == ["B"]
    assert result.activities_that_can_proceed_simultaneously == [["A", "B"]]
    schedules = {item.activity_id: item for item in result.activities}
    assert schedules["A"].earliest_start == schedules["B"].earliest_start == 0
    assert schedules["A"].total_float == 3
    assert schedules["B"].total_float == 0


def test_multiple_branches_and_multiple_predecessors_use_longest_predecessor():
    activities = [
        activity("A", 4),
        activity("B", 7),
        activity("C", 2, ["A"]),
        activity("D", 3, ["B"]),
        activity("E", 1, ["C", "D"]),
    ]
    result = calculate_schedule("project-1", activities)

    assert result.total_estimated_acquisition_duration_days == 11
    assert result.critical_path == ["B", "D", "E"]
    schedules = {item.activity_id: item for item in result.activities}
    assert schedules["E"].earliest_start == 10
    assert schedules["E"].earliest_finish == 11
    assert schedules["A"].total_float == 4
    assert schedules["C"].total_float == 4


def test_circular_dependencies_are_rejected():
    with pytest.raises(ScheduleValidationError) as error:
        calculate_schedule("project-1", [activity("A", 1, ["B"]), activity("B", 1, ["A"])])

    assert any(warning.type == "circular_dependency" for warning in error.value.warnings)


def test_missing_predecessor_is_rejected():
    with pytest.raises(ScheduleValidationError) as error:
        calculate_schedule("project-1", [activity("A", 1, ["MISSING"])])

    warning = error.value.warnings[0]
    assert warning.type == "missing_predecessor"
    assert warning.details == {"predecessor_id": "MISSING"}


def test_zero_duration_activity_is_supported():
    result = calculate_schedule("project-1", [activity("A", 0), activity("B", 2, ["A"])])

    assert result.total_estimated_acquisition_duration_days == 2
    assert result.activities[0].earliest_start == result.activities[0].earliest_finish == 0
    assert result.critical_path == ["A", "B"]
    assert result.activities_that_can_proceed_simultaneously == []


def test_ml_parcel_delay_is_used_once_for_multiple_landowners():
    rows = [
        dict(BASE_ROW, landowner_id="owner-1", owner_sequence_in_parcel=1, delay_time=10),
        dict(BASE_ROW, landowner_id="owner-2", owner_sequence_in_parcel=2, delay_time=10),
    ]
    api = new_client(rows)
    response = api.post(
        "/api/ai/scheduling/project-1/dependencies",
        json={
            "project_id": "project-1",
            "activities": [
                {
                    "activity_id": "parcel-activity",
                    "parcel_id": "parcel-1",
                    "activity_name": "Acquire parcel 1",
                    "depends_on": [],
                }
            ],
        },
    )
    assert response.status_code == 200
    stored = response.json()["activities"][0]
    assert stored["duration_days"] == 10
    assert stored["duration_source"] == "ml_parcel_prediction"

    schedule = api.post("/api/ai/scheduling/project-1/calculate")
    assert schedule.status_code == 200
    result = schedule.json()["result"]
    assert result["activity_count"] == 1
    assert result["total_estimated_acquisition_duration_days"] == 10
    assert result["activities"][0]["ml_predicted_delay_days"] == 10


def test_inconsistent_ml_delay_requires_explicit_duration():
    rows = [
        dict(BASE_ROW, landowner_id="owner-1", delay_time=10),
        dict(BASE_ROW, landowner_id="owner-2", owner_sequence_in_parcel=2, delay_time=20),
    ]
    api = new_client(rows)
    missing_duration = api.post(
        "/api/ai/scheduling/project-1/dependencies",
        json={
            "project_id": "project-1",
            "activities": [{
                "activity_id": "parcel-activity",
                "parcel_id": "parcel-1",
                "activity_name": "Acquire parcel 1",
                "depends_on": [],
            }],
        },
    )
    assert missing_duration.status_code == 422
    assert any(
        item["type"] == "inconsistent_ml_parcel_prediction"
        for item in missing_duration.json()["detail"]["warnings"]
    )

    explicit_duration = api.post(
        "/api/ai/scheduling/project-1/dependencies",
        json={
            "project_id": "project-1",
            "activities": [{
                "activity_id": "parcel-activity",
                "parcel_id": "parcel-1",
                "activity_name": "Acquire parcel 1",
                "duration_days": 15,
                "depends_on": [],
            }],
        },
    )
    assert explicit_duration.status_code == 200
    assert explicit_duration.json()["activities"][0]["duration_days"] == 15
    assert explicit_duration.json()["scheduling_warnings"][0]["type"] == "inconsistent_ml_parcel_prediction"


def test_scheduling_api_endpoints_and_results():
    api = new_client()
    payload = {
        "project_id": "project-1",
        "activities": [
            {
                "activity_id": "A",
                "activity_name": "Independent activity",
                "duration_days": 4,
                "depends_on": [],
            },
            {
                "activity_id": "B",
                "parcel_id": "parcel-1",
                "activity_name": "Parcel activity",
                "depends_on": ["A"],
            },
        ],
    }
    stored = api.post("/api/ai/scheduling/project-1/dependencies", json=payload)
    assert stored.status_code == 200
    assert stored.json()["success"] is True

    dependencies = api.get("/api/ai/scheduling/project-1/dependencies")
    assert dependencies.status_code == 200
    assert [item["activity_id"] for item in dependencies.json()["activities"]] == ["A", "B"]

    calculated = api.post("/api/ai/scheduling/project-1/calculate")
    assert calculated.status_code == 200
    assert calculated.json()["result"]["critical_path"] == ["A", "B"]
    assert calculated.json()["result"]["total_estimated_acquisition_duration_days"] == 14
    assert "highway construction" in calculated.json()["result"]["scope_statement"]

    results = api.get("/api/ai/scheduling/project-1/results")
    assert results.status_code == 200
    assert results.json()["result"]["critical_path_duration_days"] == 14

    critical = api.get("/api/ai/scheduling/project-1/critical-path")
    assert critical.status_code == 200
    assert critical.json()["critical_path"] == ["A", "B"]
    assert critical.json()["total_estimated_acquisition_duration_days"] == 14


def test_scheduling_api_rejects_cycles_and_missing_predecessors():
    api = new_client()
    cycle = api.post(
        "/api/ai/scheduling/project-1/dependencies",
        json={
            "project_id": "project-1",
            "activities": [
                {"activity_id": "A", "activity_name": "A", "duration_days": 1, "depends_on": ["B"]},
                {"activity_id": "B", "activity_name": "B", "duration_days": 1, "depends_on": ["A"]},
            ],
        },
    )
    assert cycle.status_code == 422
    assert cycle.json()["detail"]["warnings"][0]["type"] == "circular_dependency"

    missing = api.post(
        "/api/ai/scheduling/project-1/dependencies",
        json={
            "project_id": "project-1",
            "activities": [
                {"activity_id": "A", "activity_name": "A", "duration_days": 1, "depends_on": ["MISSING"]},
            ],
        },
    )
    assert missing.status_code == 422
    assert missing.json()["detail"]["warnings"][0]["type"] == "missing_predecessor"


def test_schedule_definition_is_not_replaced_when_validation_fails():
    api = new_client()
    valid = {
        "project_id": "project-1",
        "activities": [{"activity_id": "valid", "activity_name": "Valid", "duration_days": 2, "depends_on": []}],
    }
    assert api.post("/api/ai/scheduling/project-1/dependencies", json=valid).status_code == 200

    invalid = {
        "project_id": "project-1",
        "activities": [{"activity_id": "bad", "activity_name": "Bad", "duration_days": 1, "depends_on": ["missing"]}],
    }
    assert api.post("/api/ai/scheduling/project-1/dependencies", json=invalid).status_code == 422
    current = api.get("/api/ai/scheduling/project-1/dependencies")
    assert [item["activity_id"] for item in current.json()["activities"]] == ["valid"]
