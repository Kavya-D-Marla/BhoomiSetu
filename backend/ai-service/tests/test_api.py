"""API tests for the Phase 1 AI dataset service."""

from io import BytesIO

import pandas as pd
from fastapi.testclient import TestClient

from app.main import app
from app import main


def make_workbook() -> bytes:
    rows = [
        {
            "landowner_id": "owner-1",
            "parcel_id": "parcel-1",
            "project_id": "project-1",
            "landowner_name": "Owner One",
            "phone_number": "9876543210",
            "email": "one@example.com",
            "address": "Address One",
            "owner_sequence_in_parcel": 1,
            "reason": "Boundary | Legal stay",
            "delay_time": 12,
        },
        {
            "landowner_id": "owner-2",
            "parcel_id": "parcel-1",
            "project_id": "project-1",
            "landowner_name": "Owner Two",
            "phone_number": None,
            "email": None,
            "address": "Address Two",
            "owner_sequence_in_parcel": 2,
            "reason": "Boundary | Legal stay",
            "delay_time": 12,
        },
        {
            "landowner_id": "owner-3",
            "parcel_id": "parcel-2",
            "project_id": "project-1",
            "landowner_name": "Owner Three",
            "phone_number": "9876543212",
            "email": "three@example.com",
            "address": "Address Three",
            "owner_sequence_in_parcel": 1,
            "reason": None,
            "delay_time": None,
        },
    ]
    frame = pd.DataFrame(rows)
    output = BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        frame.to_excel(writer, index=False, sheet_name="Landowner_Contacts")
        pd.DataFrame({"field": ["parcel_id"], "meaning": ["Parcel identifier"]}).to_excel(
            writer, index=False, sheet_name="Data_Dictionary"
        )
        pd.DataFrame({"notes": ["Synthetic test workbook"]}).to_excel(
            writer, index=False, sheet_name="README"
        )
    return output.getvalue()


def client() -> TestClient:
    main.data_store.clear_dataset()
    return TestClient(app)


def test_upload_and_summary_endpoints():
    api = client()
    response = api.post(
        "/api/ai/dataset/upload",
        files={"file": ("dataset.xlsx", make_workbook(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["selected_sheet"] == "Landowner_Contacts"
    assert body["stats"]["total_records"] == 3
    assert body["stats"]["unique_parcels"] == 2
    assert body["stats"]["delayed_unique_parcels"] == 1
    assert body["stats"]["non_delayed_unique_parcels"] == 1

    summary = api.get("/api/ai/dataset/summary")
    assert summary.status_code == 200
    assert summary.json()["stats"]["unique_landowners"] == 3


def test_projects_project_details_and_parcel_details():
    api = client()
    upload = api.post(
        "/api/ai/dataset/upload",
        files={"file": ("dataset.xlsx", make_workbook(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert upload.status_code == 200

    projects = api.get("/api/ai/dataset/projects")
    assert projects.status_code == 200
    assert projects.json()["projects"] == ["project-1"]

    project = api.get("/api/ai/dataset/project/project-1")
    assert project.status_code == 200
    project_body = project.json()["project"]
    assert project_body["unique_parcel_count"] == 2
    assert project_body["delayed_parcel_count"] == 1
    assert len(project_body["parcel_details"]) == 2

    parcel = api.get("/api/ai/dataset/parcel/parcel-1")
    assert parcel.status_code == 200
    parcel_body = parcel.json()["parcel"]
    assert parcel_body["delay_time_days"] == 12
    assert parcel_body["delay_reasons"] == ["Boundary", "Legal stay"]
    assert parcel_body["landowner_count"] == 2
    assert [owner["owner_sequence_in_parcel"] for owner in parcel_body["landowners"]] == ["1", "2"]


def test_upload_rejects_non_xlsx_and_missing_columns():
    api = client()
    invalid_extension = api.post(
        "/api/ai/dataset/upload",
        files={"file": ("dataset.csv", b"a,b\n1,2\n", "text/csv")},
    )
    assert invalid_extension.status_code == 400

    frame = pd.DataFrame({"parcel_id": ["parcel-1"]})
    output = BytesIO()
    frame.to_excel(output, index=False, engine="openpyxl")
    missing = api.post(
        "/api/ai/dataset/upload",
        files={"file": ("missing.xlsx", output.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert missing.status_code == 200
    body = missing.json()
    assert body["success"] is False
    assert body["column_validation"]["all_present"] is False
    assert body["errors"][0]["type"] == "missing_columns"
