"""
BhoomiSetu AI Service – Main Application Entry Point

FastAPI backend for the AI module of the BhoomiSetu Land Acquisition
Planning and Delay Prediction System.

Provides Excel dataset upload, validation, and aggregation endpoints
for the AI module's dataset integration and processing backend (Phase 1).

The backend is designed to:
- Accept .xlsx Excel files with 10 required columns
- Validate data integrity and flag inconsistencies
- Group landowners by parcel, compute parcel-level statistics
- Expose REST API endpoints for dataset queries
- Preserve original uploaded files for auditability
- Structure code for future database replacement
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .schemas.dataset_schema import DatasetSchema
from .database.config import DatabaseSettings
from .database.session import SessionLocal, verify_database_connection
from .database.repositories import DatabaseConversationStore, DatabaseDatasetStore, DatabaseNotificationStore
from .routes.dataset_routes import DatasetRoutes
from .routes.analysis_routes import AnalysisRoutes
from .routes.scheduling_routes import SchedulingRoutes
from .routes.chat_routes import ChatRoutes
from .services.chat_service import ChatLLMProvider, ChatService
from .services.llm_provider import build_llm_provider
from .routes.report_routes import ReportRoutes
from .routes.notification_routes import NotificationRoutes
from .services.notification_service import NotificationService, NotificationStore

app = FastAPI(
    title="BhoomiSetu AI Service",
    description=(
        "AI module backend for BhoomiSetu Land Acquisition Planning System. "
        "Handles Excel dataset upload, validation, and aggregation for ML prediction "
        "and risk assessment modules."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# CORS configuration for local frontend development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000", "http://127.0.0.1:5173", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Select persistent PostgreSQL repositories when DATABASE_URL is configured.
# Without it, the existing in-memory adapter remains available for local tests.
database_settings = DatabaseSettings.from_environment()
if database_settings.url and SessionLocal is not None:
    data_store = DatabaseDatasetStore(SessionLocal)
    conversation_store = DatabaseConversationStore(SessionLocal)
    notification_store = DatabaseNotificationStore(SessionLocal)
else:
    data_store = DatasetSchema()
    conversation_store = None
    notification_store = NotificationStore()
data_store.notification_store = notification_store
notification_service = NotificationService(data_store, notification_store=notification_store)

# Register API routes with the application-lifetime data store.
chat_service = ChatService(
    conversation_store=conversation_store,
    chat_provider=ChatLLMProvider(build_llm_provider()),
    dataset_store=data_store,
)
app.include_router(
    DatasetRoutes(data_store, on_dataset_changed=chat_service.conversations.clear).routes,
    prefix="/api/ai",
    tags=["AI Dataset"],
)
analysis_routes = AnalysisRoutes(data_store)
app.include_router(analysis_routes.routes, prefix="/api/ai", tags=["AI Analysis"])
scheduling_routes = SchedulingRoutes(data_store)
app.include_router(scheduling_routes.routes, prefix="/api/ai", tags=["AI Scheduling"])
chat_routes = ChatRoutes(data_store, chat_service)
app.include_router(chat_routes.routes, prefix="/api/ai", tags=["AI Chat"])
report_routes = ReportRoutes(data_store)
app.include_router(report_routes.routes, prefix="/api/ai", tags=["AI Reports"])
notification_routes = NotificationRoutes(data_store, notification_service)
app.include_router(notification_routes.routes, prefix="/api/ai", tags=["AI Notifications"])


@app.get("/", include_in_schema=False)
async def root():
    """Root endpoint returning service status."""
    return {
        "service": "BhoomiSetu AI Service",
        "version": "1.0.0",
        "status": "operational",
        "phase": "Phase 3: Dependency Scheduling and Critical Path Analysis",
    }


@app.get("/health", include_in_schema=False)
async def health_check():
    """Health check endpoint."""
    return {"status": "healthy", "service": "ai-service"}


from app.parcel_ml import router as parcel_router
app.include_router(parcel_router)
