"""Pydantic schemas for the Phase 4 officer chatbot."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


ChatIntent = Literal[
    "dataset_information",
    "parcel_information",
    "delay_analysis",
    "recommendations",
    "scheduling",
    "critical_path",
    "project_comparison",
    "project_information",
    "unknown",
]
ChatSource = Literal["llm", "deterministic_fallback"]


class CreateConversationRequest(BaseModel):
    title: str | None = Field(default=None, max_length=200)

    @field_validator("title")
    @classmethod
    def normalize_title(cls, value: str | None) -> str | None:
        return value.strip() if value else value


class ChatMessageRequest(BaseModel):
    conversation_id: str | None = None
    question: str = Field(min_length=1, max_length=4000)

    @field_validator("question", "conversation_id")
    @classmethod
    def normalize_text(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value


class ChatTurn(BaseModel):
    user_question: str
    assistant_response: str
    detected_intent: ChatIntent
    referenced_projects: list[str] = Field(default_factory=list)
    referenced_parcels: list[str] = Field(default_factory=list)
    supporting_data: dict[str, Any] = Field(default_factory=dict)
    timestamp: datetime
    response_source: ChatSource = "deterministic_fallback"


class ConversationResponse(BaseModel):
    success: bool
    conversation_id: str
    title: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    messages: list[ChatTurn] = Field(default_factory=list)
    message: str | None = None


class ChatMessageResponse(BaseModel):
    conversation_id: str
    user_question: str
    assistant_response: str
    detected_intent: ChatIntent
    referenced_projects: list[str] = Field(default_factory=list)
    referenced_parcels: list[str] = Field(default_factory=list)
    supporting_data: dict[str, Any] = Field(default_factory=dict)
    timestamp: datetime
    response_source: ChatSource = "deterministic_fallback"
