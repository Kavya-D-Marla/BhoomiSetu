"""Phase 4 grounded officer chatbot tests."""

from io import BytesIO

import pandas as pd
from fastapi.testclient import TestClient

from app import main
from app.main import app
from app.services.chat_service import ChatLLMProvider, ChatService, ConversationStore
from app.services.llm_provider import ExplanationProvider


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


def workbook(rows: list[dict]) -> bytes:
    output = BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        pd.DataFrame(rows).to_excel(writer, index=False, sheet_name="Landowner_Contacts")
    return output.getvalue()


def reset_client(rows: list[dict] | None = None) -> TestClient:
    main.data_store.clear_dataset()
    main.chat_service.conversations.clear()
    main.chat_service.chat_provider = ChatLLMProvider(None)
    api = TestClient(app)
    response = api.post(
        "/api/ai/dataset/upload",
        files={
            "file": (
                "chat.xlsx",
                workbook(rows or [BASE]),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert response.status_code == 200
    assert response.json()["success"] is True
    return api


def schedule_project(api: TestClient) -> None:
    payload = {
        "project_id": "project-1",
        "activities": [
            {"activity_id": "A", "activity_name": "Review", "duration_days": 4, "depends_on": []},
            {"activity_id": "B", "parcel_id": "parcel-1", "activity_name": "Acquire parcel", "depends_on": ["A"]},
        ],
    }
    assert api.post("/api/ai/scheduling/project-1/dependencies", json=payload).status_code == 200
    assert api.post("/api/ai/scheduling/project-1/calculate").status_code == 200


def test_dataset_question_uses_deterministic_numerical_retrieval():
    api = reset_client()
    response = api.post("/api/ai/chat/message", json={"question": "How many delayed parcels and landowners are in the dataset?"})

    assert response.status_code == 200
    body = response.json()
    assert body["detected_intent"] == "dataset_information"
    assert "1 delayed parcel(s)" in body["assistant_response"]
    assert "1 unique landowner(s)" in body["assistant_response"]
    assert body["supporting_data"]["delayed_parcels"] == 1
    assert body["response_source"] == "deterministic_fallback"


def test_parcel_question_returns_details_without_contact_privacy_leak():
    api = reset_client()
    response = api.post("/api/ai/chat/message", json={"question": "Tell me about parcel parcel-1"})

    assert response.status_code == 200
    body = response.json()
    assert body["detected_intent"] == "parcel_information"
    assert body["referenced_parcels"] == ["parcel-1"]
    assert body["supporting_data"]["parcel"]["landowner_count"] == 1
    serialized = response.text
    assert "+91-9999999999" not in serialized
    assert "owner@example.com" not in serialized
    assert "Private Address" not in serialized


def test_delay_analysis_and_recommendations_use_phase2_service():
    api = reset_client()
    delay = api.post("/api/ai/chat/message", json={"question": "Why is parcel-1 delayed?"})
    assert delay.status_code == 200
    assert delay.json()["detected_intent"] == "delay_analysis"
    assert "Compensation dispute" in delay.json()["assistant_response"]
    assert delay.json()["supporting_data"]["analysis"]["predicted_delay_days"] == 12

    recommendation = api.post("/api/ai/chat/message", json={"question": "What recommendations apply to parcel-1?"})
    assert recommendation.status_code == 200
    assert recommendation.json()["detected_intent"] == "recommendations"
    assert "Compensation and Valuation" in recommendation.json()["assistant_response"]
    assert "Land Acquisition and Grievance" in recommendation.json()["assistant_response"]


def test_no_delay_parcel_is_reported_without_recommendations():
    rows = [dict(BASE, reason=None, delay_time=None)]
    api = reset_client(rows)
    response = api.post("/api/ai/chat/message", json={"question": "Why is parcel-1 delayed?"})

    assert response.status_code == 200
    assert "does not identify a predicted delay" in response.json()["assistant_response"]
    assert response.json()["supporting_data"]["analysis"]["recommendations"] == []


def test_scheduling_and_critical_path_questions_use_phase3_results():
    api = reset_client()
    schedule_project(api)

    schedule = api.post("/api/ai/chat/message", json={"question": "What is the acquisition schedule for project-1?"})
    assert schedule.status_code == 200
    assert schedule.json()["detected_intent"] == "scheduling"
    assert "16.0 day(s)" in schedule.json()["assistant_response"]
    assert schedule.json()["supporting_data"]["schedule"]["critical_path"] == ["A", "B"]

    critical = api.post("/api/ai/chat/message", json={"question": "What is the critical path for project-1?"})
    assert critical.status_code == 200
    assert critical.json()["detected_intent"] == "critical_path"
    assert "A → B" in critical.json()["assistant_response"]


def test_scheduling_unavailable_is_clear():
    api = reset_client()
    response = api.post("/api/ai/chat/message", json={"question": "What is the critical path for project-1?"})

    assert response.status_code == 200
    assert "No calculated scheduling result is available" in response.json()["assistant_response"]


def test_project_comparison_is_grounded_and_numerically_sorted():
    rows = [
        dict(BASE, parcel_id="parcel-1", project_id="project-1", delay_time=12),
        dict(BASE, landowner_id="owner-2", parcel_id="parcel-2", project_id="project-1", delay_time=None, reason=None),
        dict(BASE, landowner_id="owner-3", parcel_id="parcel-3", project_id="project-2", delay_time=20, reason="Pending court case"),
    ]
    api = reset_client(rows)
    response = api.post("/api/ai/chat/message", json={"question": "Compare projects and identify the project with the highest delay indicators"})

    assert response.status_code == 200
    body = response.json()
    assert body["detected_intent"] == "project_comparison"
    assert body["referenced_projects"] == []
    projects = body["supporting_data"]["projects"]
    assert projects[0]["project_id"] == "project-2"
    assert projects[0]["delayed_parcels"] == 1
    assert "project-2" in body["assistant_response"]


def test_follow_up_reuses_previous_parcel_reference_and_conversation_lifecycle():
    api = reset_client()
    created = api.post("/api/ai/chat/conversations", json={"title": "Officer review"})
    assert created.status_code == 200
    conversation_id = created.json()["conversation_id"]

    first = api.post("/api/ai/chat/message", json={
        "conversation_id": conversation_id,
        "question": "Why is parcel-1 delayed?",
    })
    assert first.status_code == 200
    second = api.post("/api/ai/chat/message", json={
        "conversation_id": conversation_id,
        "question": "What should we do next?",
    })
    assert second.status_code == 200
    assert second.json()["referenced_parcels"] == ["parcel-1"]

    history = api.get(f"/api/ai/chat/conversations/{conversation_id}")
    assert history.status_code == 200
    assert len(history.json()["messages"]) == 2

    deleted = api.delete(f"/api/ai/chat/conversations/{conversation_id}")
    assert deleted.status_code == 200
    assert api.get(f"/api/ai/chat/conversations/{conversation_id}").status_code == 404


def test_missing_information_and_unknown_conversation_are_clear():
    api = reset_client()
    missing = api.post("/api/ai/chat/message", json={"question": "Tell me about parcel-999"})
    assert missing.status_code == 200
    assert "not available" in missing.json()["assistant_response"]

    unknown = api.post("/api/ai/chat/message", json={"conversation_id": "missing", "question": "hello"})
    assert unknown.status_code == 404


def test_chat_llm_failure_falls_back_without_changing_grounded_values():
    class FailingProvider(ExplanationProvider):
        def explain_delay(self, **kwargs):
            raise RuntimeError("unavailable")

    main.chat_service.chat_provider = ChatLLMProvider(FailingProvider())
    api = reset_client()
    # reset_client intentionally restores offline provider for endpoint tests;
    # exercise the service directly with a failing provider instead.
    from app.services.chat_service import ChatService
    from app.data_processing.data_cleaner import clean_and_validate_dataset

    result = clean_and_validate_dataset(pd.DataFrame([BASE]), "chat.xlsx")
    service = ChatService(chat_provider=ChatLLMProvider(FailingProvider()))
    turn = service.answer("Why is parcel-1 delayed?", result)
    assert turn.response_source == "deterministic_fallback"
    assert "12 day(s)" in turn.assistant_response
    assert turn.supporting_data["analysis"]["predicted_delay_days"] == 12
