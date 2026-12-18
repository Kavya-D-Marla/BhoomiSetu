"""Phase 2 analysis, fallback, recommendation, and endpoint tests."""

from io import BytesIO

import pandas as pd
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.data_processing.data_cleaner import clean_and_validate_dataset
from app.services.analysis_service import DelayAnalysisService
from app.services.llm_provider import AnthropicExplanationProvider, build_llm_provider


REQUIRED = {
    "landowner_id": "owner-1",
    "parcel_id": "parcel-1",
    "project_id": "project-1",
    "landowner_name": "Owner One",
    "phone_number": "9876543210",
    "email": "one@example.com",
    "address": "Address One",
    "owner_sequence_in_parcel": 1,
    "reason": "Compensation dispute",
    "delay_time": 12,
}


def make_result(rows: list[dict] | None = None) -> dict:
    frame = pd.DataFrame(rows or [REQUIRED])
    return clean_and_validate_dataset(frame, "analysis-test.xlsx")


def make_workbook(rows: list[dict]) -> bytes:
    frame = pd.DataFrame(rows)
    output = BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        frame.to_excel(writer, index=False, sheet_name="Landowner_Contacts")
    return output.getvalue()


def upload_rows(api: TestClient, rows: list[dict]) -> dict:
    response = api.post(
        "/api/ai/dataset/upload",
        files={
            "file": (
                "phase2.xlsx",
                make_workbook(rows),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert response.status_code == 200
    return response.json()


def new_client() -> TestClient:
    main.data_store.clear_dataset()
    # Endpoint tests are deterministic and must never make billed outbound calls.
    main.analysis_routes.analysis_service.explanation_provider = None
    return TestClient(app)


def test_single_reason_generates_explanation_and_recommendation():
    result = make_result()
    analysis = DelayAnalysisService().analyze_parcel(result["parcels"]["parcel-1"])

    assert analysis.is_delayed is True
    assert analysis.predicted_delay_days == 12
    assert analysis.ml_delay_reasons == ["Compensation dispute"]
    assert analysis.analysis_source == "deterministic_fallback"
    assert "12 day" in analysis.ai_explanation
    assert len(analysis.recommendations) == 1
    assert analysis.recommendations[0].suggested_department == "Compensation and Valuation"
    assert analysis.recommendations[0].priority == "high"
    assert analysis.recommendations[0].human_approval_required is True


def test_multiple_reasons_generate_multiple_recommendations_once_each():
    row = dict(REQUIRED, reason="Compensation dispute | Pending objection | Survey pending")
    result = make_result([row])
    analysis = DelayAnalysisService().analyze_parcel(result["parcels"]["parcel-1"])

    assert analysis.ml_delay_reasons == ["Compensation dispute", "Pending objection", "Survey pending"]
    assert len(analysis.recommendations) == 3
    assert {item.priority for item in analysis.recommendations} == {"high", "medium"}
    assert analysis.priority == "high"
    assert "Compensation dispute" in analysis.recommendations[0].explanation


def test_no_predicted_delay_has_no_recommendations():
    row = dict(REQUIRED, reason=None, delay_time=None)
    result = make_result([row])
    analysis = DelayAnalysisService().analyze_parcel(result["parcels"]["parcel-1"])

    assert analysis.is_delayed is False
    assert analysis.predicted_delay_days is None
    assert analysis.ml_delay_reasons == []
    assert analysis.recommendations == []
    assert analysis.priority is None
    assert "does not identify a predicted delay" in analysis.ai_explanation


def test_missing_reason_and_invalid_delay_are_reported():
    missing_reason = dict(REQUIRED, reason=None, delay_time=8)
    result = make_result([missing_reason])
    assert result["status"] == "success"
    assert any(w["type"] == "reason_delay_inconsistency" for w in result["warnings"])

    invalid_delay = dict(REQUIRED, delay_time="not-a-number")
    invalid_result = make_result([invalid_delay])
    assert invalid_result["status"] == "error"
    assert invalid_result["errors"][0]["type"] == "invalid_delay_time"


def test_llm_unavailable_or_failing_uses_deterministic_fallback():
    class FailingProvider:
        def explain_delay(self, **kwargs):
            raise RuntimeError("provider unavailable")

    result = make_result()
    analysis = DelayAnalysisService(FailingProvider()).analyze_parcel(result["parcels"]["parcel-1"])
    assert analysis.analysis_source == "deterministic_fallback"
    assert analysis.ai_explanation


def test_successful_llm_provider_is_used_without_changing_prediction():
    class FakeBlock:
        type = "text"
        text = "The supplied prediction identifies a compensation-related delay."

    class FakeResponse:
        content = [FakeBlock()]

    class FakeMessages:
        def __init__(self):
            self.requests = []

        def create(self, **kwargs):
            self.requests.append(kwargs)
            return FakeResponse()

    class FakeClient:
        def __init__(self):
            self.messages = FakeMessages()

    fake_client = FakeClient()
    provider = AnthropicExplanationProvider(fake_client, "test-model")
    result = make_result()
    original = result["parcels"]["parcel-1"]
    analysis = DelayAnalysisService(provider).analyze_parcel(original)

    assert analysis.analysis_source == "llm"
    assert analysis.predicted_delay_days == 12
    assert analysis.ml_delay_reasons == ["Compensation dispute"]
    request_text = fake_client.messages.requests[0]["messages"][0]["content"]
    assert "Owner One" not in request_text
    assert "9876543210" not in request_text
    assert "one@example.com" not in request_text
    assert "Compensation dispute" in request_text


def test_provider_builder_can_be_disabled(monkeypatch):
    monkeypatch.setenv("AI_LLM_ENABLED", "false")
    assert build_llm_provider() is None


def test_project_analysis_uses_unique_parcels_and_parcel_level_reason_counts():
    rows = [
        dict(REQUIRED, landowner_id="owner-1", parcel_id="parcel-1", reason="Pending objection", delay_time=10),
        dict(REQUIRED, landowner_id="owner-2", parcel_id="parcel-1", owner_sequence_in_parcel=2, reason="Pending objection", delay_time=10),
        dict(REQUIRED, landowner_id="owner-3", parcel_id="parcel-2", reason=None, delay_time=None),
    ]
    result = make_result(rows)
    analysis = DelayAnalysisService().analyze_project(result, "project-1")

    assert analysis is not None
    assert analysis.total_unique_parcels == 2
    assert analysis.delayed_unique_parcels == 1
    assert analysis.non_delayed_unique_parcels == 1
    assert analysis.total_owner_parcel_records == 3
    assert analysis.delay_reason_distribution == {"Pending objection": 1}
    assert len(analysis.parcel_analyses) == 2


def test_phase2_endpoints_return_expected_json():
    rows = [
        dict(REQUIRED, landowner_id="owner-1", parcel_id="parcel-1", reason="Pending court case | Survey pending", delay_time=14),
        dict(REQUIRED, landowner_id="owner-2", parcel_id="parcel-1", owner_sequence_in_parcel=2, reason="Pending court case | Survey pending", delay_time=14),
        dict(REQUIRED, landowner_id="owner-3", parcel_id="parcel-2", reason=None, delay_time=None),
    ]
    api = new_client()
    upload = upload_rows(api, rows)
    assert upload["success"] is True

    parcel_response = api.post("/api/ai/analysis/parcel/parcel-1")
    assert parcel_response.status_code == 200
    parcel = parcel_response.json()["analysis"]
    assert parcel["parcel_id"] == "parcel-1"
    assert parcel["predicted_delay_days"] == 14
    assert parcel["ml_delay_reasons"] == ["Pending court case", "Survey pending"]
    assert len(parcel["recommendations"]) == 2
    assert parcel["analysis_source"] == "deterministic_fallback"

    project_response = api.post("/api/ai/analysis/project/project-1")
    assert project_response.status_code == 200
    project = project_response.json()["analysis"]
    assert project["total_unique_parcels"] == 2
    assert project["delayed_unique_parcels"] == 1
    assert project["delay_reason_distribution"] == {"Pending court case": 1, "Survey pending": 1}

    delayed_response = api.get("/api/ai/analysis/delayed-parcels")
    assert delayed_response.status_code == 200
    assert delayed_response.json()["count"] == 1
    assert delayed_response.json()["delayed_parcels"][0]["parcel_id"] == "parcel-1"

    recommendations_response = api.get("/api/ai/analysis/recommendations/parcel-1")
    assert recommendations_response.status_code == 200
    recommendations = recommendations_response.json()
    assert len(recommendations["recommendations"]) == 2
    assert recommendations["priority"] == "high"


def test_analysis_endpoints_report_not_found_without_mutating_dataset():
    api = new_client()
    upload_rows(api, [REQUIRED])

    parcel = api.post("/api/ai/analysis/parcel/not-found")
    project = api.post("/api/ai/analysis/project/not-found")
    recommendations = api.get("/api/ai/analysis/recommendations/not-found")

    assert parcel.status_code == project.status_code == recommendations.status_code == 200
    assert parcel.json()["success"] is False
    assert project.json()["success"] is False
    assert recommendations.json()["success"] is False


def test_ml_export_to_ai_recommendations():
    from pathlib import Path

    workbook = (Path(__file__).resolve().parents[3] / "ml-development" /
                "outputs" / "delayed_landowners_predicted.xlsx")
    rows = pd.read_excel(workbook, nrows=10)
    first = rows.iloc[0]
    api = new_client()
    upload_rows(api, rows.to_dict("records"))

    project = api.post(f"/api/ai/analysis/project/{first.project_id}")
    assert project.status_code == 200
    assert project.json()["analysis"]["delayed_unique_parcels"] > 0

    parcel = api.post(f"/api/ai/analysis/parcel/{first.parcel_id}")
    assert parcel.status_code == 200
    assert parcel.json()["analysis"]["parcel_id"] == first.parcel_id

    result = api.get(f"/api/ai/analysis/recommendations/{first.parcel_id}")
    assert result.status_code == 200
    assert result.json()["project_id"] == first.project_id
    assert result.json()["recommendations"]
