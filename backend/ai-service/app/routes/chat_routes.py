"""Phase 4 AI officer chatbot endpoints."""

from fastapi import APIRouter, HTTPException, status

from ..schemas.chat_schema import (
    ChatMessageRequest,
    ChatMessageResponse,
    ConversationResponse,
    CreateConversationRequest,
)
from ..services.chat_service import ChatService


class ChatRoutes:
    """Conversation routes backed by the process-local chat repository."""

    def __init__(self, dataset_store, chat_service: ChatService):
        self.dataset_store = dataset_store
        self.chat_service = chat_service
        self.routes = APIRouter()
        self._register_routes()

    def _register_routes(self) -> None:
        self.routes.add_api_route(
            "/chat/conversations",
            self.create_conversation,
            methods=["POST"],
            response_model=ConversationResponse,
            summary="Create an officer chatbot conversation",
        )
        self.routes.add_api_route(
            "/chat/message",
            self.send_message,
            methods=["POST"],
            response_model=ChatMessageResponse,
            summary="Ask the AI officer chatbot a grounded question",
        )
        self.routes.add_api_route(
            "/chat/conversations/{conversation_id}",
            self.get_conversation,
            methods=["GET"],
            response_model=ConversationResponse,
            summary="Retrieve a chatbot conversation",
        )
        self.routes.add_api_route(
            "/chat/conversations/{conversation_id}",
            self.delete_conversation,
            methods=["DELETE"],
            response_model=ConversationResponse,
            summary="Clear a chatbot conversation",
        )

    def _require_dataset(self) -> dict:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No dataset has been uploaded yet. Please upload a dataset first.",
            )
        return self.dataset_store.data

    @staticmethod
    def _conversation_response(conversation: dict, *, message: str | None = None) -> ConversationResponse:
        return ConversationResponse(
            success=True,
            conversation_id=conversation["conversation_id"],
            title=conversation.get("title"),
            created_at=conversation.get("created_at"),
            updated_at=conversation.get("updated_at"),
            messages=conversation.get("messages", []),
            message=message,
        )

    async def create_conversation(self, payload: CreateConversationRequest) -> ConversationResponse:
        conversation = self.chat_service.conversations.create(payload.title)
        return self._conversation_response(conversation)

    async def send_message(self, payload: ChatMessageRequest) -> ChatMessageResponse:
        result = self._require_dataset()
        conversation_id = payload.conversation_id
        if conversation_id:
            conversation = self.chat_service.conversations.get(conversation_id)
            if conversation is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Conversation '{conversation_id}' not found.",
                )
        else:
            conversation = self.chat_service.conversations.create()
            conversation_id = conversation["conversation_id"]

        turn = self.chat_service.answer(payload.question, result, conversation_id)
        self.chat_service.conversations.save_turn(conversation_id, turn)
        return ChatMessageResponse(
            conversation_id=conversation_id,
            user_question=turn.user_question,
            assistant_response=turn.assistant_response,
            detected_intent=turn.detected_intent,
            referenced_projects=turn.referenced_projects,
            referenced_parcels=turn.referenced_parcels,
            supporting_data=turn.supporting_data,
            timestamp=turn.timestamp,
            response_source=turn.response_source,
        )

    async def get_conversation(self, conversation_id: str) -> ConversationResponse:
        conversation = self.chat_service.conversations.get(conversation_id)
        if conversation is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Conversation '{conversation_id}' not found.",
            )
        return self._conversation_response(conversation)

    async def delete_conversation(self, conversation_id: str) -> ConversationResponse:
        conversation = self.chat_service.conversations.get(conversation_id)
        if conversation is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Conversation '{conversation_id}' not found.",
            )
        self.chat_service.conversations.delete(conversation_id)
        return ConversationResponse(
            success=True,
            conversation_id=conversation_id,
            message="Conversation cleared.",
        )
