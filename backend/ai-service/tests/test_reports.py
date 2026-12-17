"""Phase 5 PDF and Excel report generation tests."""

from io import BytesIO

import openpyxl
import pandas as pd
from fastapi.testclient import TestClient

from app import main
from app.main import app


BASE = {
    "landowner_id": "owner-1",
    "parcel_id": "parcel-1",
    "project_id": "project-1",
    "landowner_name": "Owner One",
    "phone_number": "+91-9999999999",
    "email": "owner@example.com",
    "address": "Private Address",
    "owner_sequence_in_parcel": 1,
    "reason": "Compensation dispute | Pending objection",
    "delay_time": 12,
}


def make_workbook(rows: list[dict]) -> bytes:
    output = BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        pd.DataFrame(rows).to_excel(writer, index=False, sheet_name="Landowner_Contacts")
    return output.getvalue()


def client_with_rows(rows: list[dict] | None = None) -> TestClient:
    main.data_store.clear_dataset()
    main.chat_service.conversations.clear()
    api = TestClient(app)
    response = api.post(
        "/api/ai/dataset/upload",
        files={
            "file": (
                "reports.xlsx",
                make_workbook(rows or [BASE]),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert response.status_code == 200
    assert response.json()["success"] is True
    return api


def add_schedule(api: TestClient) -> None:
    response = api.post(
        "/api/ai/scheduling/project-1/dependencies",
        json={
            "project_id": "project-1",
            "activities": [
                {"activity_id": "A", "activity_name": "Review", "duration_days": 4, "depends_on": []},
                {"activity_id": "B", "parcel_id": "parcel-1", "activity_name": "Acquire parcel", "depends_on": ["A"]},
            ],
        },
    )
    assert response.status_code == 200
    assert api.post("/api/ai/scheduling/project-1/calculate").status_code == 200


def test_project_pdf_download_contains_report_content_and_headers():
    api = client_with_rows()
    response = api.post("/api/ai/reports/project/project-1/pdf", json={})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/pdf")
    assert "bhoomisetu_project_project-1.pdf" in response.headers["content-disposition"]
    assert response.content.startswith(b"%PDF")
    assert len(response.content) > 1000


def test_project_excel_has_expected_sheets_and_unique_parcel_rows():
    rows = [
        dict(BASE, landowner_id="owner-1", owner_sequence_in_parcel=1),
        dict(BASE, landowner_id="owner-2", owner_sequence_in_parcel=2),
        dict(BASE, parcel_id="parcel-2", landowner_id="owner-3", reason=None, delay_time=None),
    ]
    api = client_with_rows(rows)
    response = api.post("/api/ai/reports/project/project-1/excel", json={})

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/vnd.openxmlformats")
    assert "bhoomisetu_project_project-1.xlsx" in response.headers["content-disposition"]
    workbook = openpyxl.load_workbook(BytesIO(response.content), read_only=True, data_only=True)
    assert set(workbook.sheetnames) == {
        "Project Summary",
        "Parcel Details",
        "Landowner Details",
        "Delay Analysis",
        "Recommendations",
    }
    parcel_rows = list(workbook["Parcel Details"].iter_rows(values_only=True))
    assert len(parcel_rows) == 3  # header + exactly two unique parcels
    assert {row[1] for row in parcel_rows[1:]} == {"parcel-1", "parcel-2"}
    landowner_rows = list(workbook["Landowner Details"].iter_rows(values_only=True))
    assert len(landowner_rows) == 4  # header + three owners
    assert "Phone Number" not in landowner_rows[0]
    assert "Email" not in landowner_rows[0]
    assert "Address" not in landowner_rows[0]


def test_parcel_reports_handle_multiple_owners_and_contact_authorization():
    rows = [
        dict(BASE, landowner_id="owner-1", owner_sequence_in_parcel=1),
        dict(BASE, landowner_id="owner-2", owner_sequence_in_parcel=2, landowner_name="Owner Two"),
    ]
    api = client_with_rows(rows)

    pdf = api.post("/api/ai/reports/parcel/parcel-1/pdf", json={})
    excel = api.post("/api/ai/reports/parcel/parcel-1/excel", json={})
    assert pdf.status_code == 200
    assert excel.status_code == 200
    assert "bhoomisetu_parcel_parcel-1.pdf" in pdf.headers["content-disposition"]
    assert "bhoomisetu_parcel_parcel-1.xlsx" in excel.headers["content-disposition"]

    workbook = openpyxl.load_workbook(BytesIO(excel.content), read_only=True, data_only=True)
    owner_rows = list(workbook["Landowner Details"].iter_rows(values_only=True))
    assert len(owner_rows) == 3
    assert {row[2] for row in owner_rows[1:]} == {"owner-1", "owner-2"}

    unauthorized = api.post(
        "/api/ai/reports/parcel/parcel-1/excel",
        json={"include_contact_details": True},
    )
    assert unauthorized.status_code == 403

    authorized = api.post(
        "/api/ai/reports/parcel/parcel-1/excel",
        json={"include_contact_details": True, "contact_authorized": True},
    )
    assert authorized.status_code == 200
    authorized_book = openpyxl.load_workbook(BytesIO(authorized.content), read_only=True, data_only=True)
    headers = list(next(authorized_book["Landowner Details"].iter_rows(values_only=True)))
    assert "Phone Number" in headers
    assert "Email" in headers
    assert "Address" in headers


def test_scheduling_report_includes_phase3_results_when_available():
    api = client_with_rows()
    add_schedule(api)
    response = api.post("/api/ai/reports/project/project-1/excel", json={})

    assert response.status_code == 200
    workbook = openpyxl.load_workbook(BytesIO(response.content), read_only=True, data_only=True)
    assert "Scheduling Activities" in workbook.sheetnames
    assert "Critical Path" in workbook.sheetnames
    critical_rows = list(workbook["Critical Path"].iter_rows(values_only=True))
    assert critical_rows[0][0] == "Critical Path"
    assert critical_rows[0][1] == "Critical Path Duration Days"
    assert any("A -> B" == row[0] for row in critical_rows[1:])


def test_project_without_schedule_reports_unavailable_and_no_fake_path():
    api = client_with_rows()
    response = api.post("/api/ai/reports/project/project-1/excel", json={})

    assert response.status_code == 200
    workbook = openpyxl.load_workbook(BytesIO(response.content), read_only=True, data_only=True)
    assert "Scheduling Activities" not in workbook.sheetnames
    assert "Critical Path" not in workbook.sheetnames


def test_no_delayed_project_has_empty_recommendations_and_preserves_nulls():
    rows = [dict(BASE, reason=None, delay_time=None)]
    api = client_with_rows(rows)
    response = api.post("/api/ai/reports/project/project-1/excel", json={})

    assert response.status_code == 200
    workbook = openpyxl.load_workbook(BytesIO(response.content), read_only=True, data_only=True)
    delay_rows = list(workbook["Delay Analysis"].iter_rows(values_only=True))
    assert delay_rows[1][1] is None
    recommendations = list(workbook["Recommendations"].iter_rows(values_only=True))
    assert len(recommendations) == 1  # header only


def test_inconsistent_delay_values_are_flagged_not_silently_replaced():
    rows = [
        dict(BASE, landowner_id="owner-1", delay_time=10),
        dict(BASE, landowner_id="owner-2", delay_time=20, owner_sequence_in_parcel=2),
    ]
    api = client_with_rows(rows)
    response = api.post("/api/ai/reports/parcel/parcel-1/excel", json={})

    assert response.status_code == 200
    workbook = openpyxl.load_workbook(BytesIO(response.content), read_only=True, data_only=True)
    delay_rows = list(workbook["Delay Analysis"].iter_rows(values_only=True))
    assert delay_rows[1][1] is None
    assert delay_rows[1][3] == "inconsistent"
    assert "inconsistent" in str(delay_rows[1][5]).lower()


def test_missing_project_and_parcel_return_404_without_server_paths():
    api = client_with_rows()
    project = api.post("/api/ai/reports/project/missing-project/pdf", json={})
    parcel = api.post("/api/ai/reports/parcel/missing-parcel/excel", json={})

    assert project.status_code == 404
    assert parcel.status_code == 404
    assert "missing-project" in project.json()["detail"]
    assert "missing-parcel" in parcel.json()["detail"]
    assert "ai-service" not in project.json()["detail"]
