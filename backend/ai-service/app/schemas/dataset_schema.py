"""Pydantic response models and replaceable in-memory dataset store."""
from datetime import datetime, timezone
from typing import Any
from pydantic import BaseModel, ConfigDict, Field


class ColumnValidationResult(BaseModel):
    required_columns: list[str]
    missing_columns: list[str]
    present_columns: list[str]
    all_present: bool


class ValidationIssue(BaseModel):
    type: str
    message: str
    count: int | None = None
    details: dict[str, Any] | None = None


class DatasetStats(BaseModel):
    total_records: int = Field(ge=0)
    unique_projects: int = Field(ge=0)
    unique_parcels: int = Field(ge=0)
    unique_landowners: int = Field(ge=0)
    total_owner_parcel_records: int = Field(ge=0)
    delayed_unique_parcels: int = Field(ge=0)
    non_delayed_unique_parcels: int = Field(ge=0)
    delay_reason_distribution: dict[str, int] = Field(default_factory=dict)


class ParcelDetail(BaseModel):
    parcel_id: str
    project_id: str | None = None
    has_delay: bool = False
    delay_reasons: list[str] = Field(default_factory=list)
    delay_time_days: float | None = None
    landowners: list[dict[str, Any]] = Field(default_factory=list)
    landowner_count: int = 0
    inconsistent_prediction: bool = False


class ProjectSummary(BaseModel):
    project_id: str
    unique_parcel_count: int
    unique_landowner_count: int
    delayed_parcel_count: int
    non_delayed_parcel_count: int
    total_owner_parcel_records: int
    delay_reason_distribution: dict[str, int] = Field(default_factory=dict)
    parcel_details: list[dict[str, Any]] = Field(default_factory=list)


class DatasetUploadResponse(BaseModel):
    success: bool
    message: str
    source_filename: str
    total_records: int
    status: str
    selected_sheet: str
    column_validation: ColumnValidationResult
    errors: list[ValidationIssue] = Field(default_factory=list)
    warnings: list[ValidationIssue] = Field(default_factory=list)
    stats: DatasetStats | None = None
    processed_at: str


class DatasetSummaryResponse(BaseModel):
    success: bool
    stats: DatasetStats
    validation_warnings: list[ValidationIssue] = Field(default_factory=list)
    source_filename: str | None = None


class ProjectsListResponse(BaseModel):
    success: bool
    projects: list[str]
    count: int


class ProjectDetailsResponse(BaseModel):
    success: bool
    project: ProjectSummary | None = None
    message: str | None = None


class ParcelDetailsResponse(BaseModel):
    success: bool
    parcel: ParcelDetail | None = None
    message: str | None = None


class DatasetSchema(BaseModel):
    """Process-local store; replace this abstraction with a database later."""
    model_config = ConfigDict(arbitrary_types_allowed=True)
    data: Any = None  # normalized processing result
    source_filename: str | None = None
    upload_errors: list[ValidationIssue] = Field(default_factory=list)
    upload_warnings: list[ValidationIssue] = Field(default_factory=list)
    upload_stats: DatasetStats | None = None
    column_validation: ColumnValidationResult | None = None
    processed_at: str | None = None
    is_processed: bool = False
    scheduling_dependencies: dict[str, Any] = Field(default_factory=dict)
    scheduling_results: dict[str, Any] = Field(default_factory=dict)
    # Repository handles are injected during app startup, never serialized into API responses.
    notification_store: Any = None

    def set_dataset(self, result: dict[str, Any], source_filename: str,
                    errors: list[ValidationIssue], warnings: list[ValidationIssue],
                    stats: DatasetStats, column_validation: ColumnValidationResult) -> None:
        self.data = result
        self.source_filename = source_filename
        self.upload_errors = errors
        self.upload_warnings = warnings
        self.upload_stats = stats
        self.column_validation = column_validation
        self.processed_at = datetime.now(timezone.utc).isoformat()
        self.is_processed = True
        self.scheduling_dependencies = {}
        self.scheduling_results = {}

    def clear_dataset(self) -> None:
        """Reset the process-local dataset store, primarily for tests."""
        self.data = None
        self.source_filename = None
        self.upload_errors = []
        self.upload_warnings = []
        self.upload_stats = None
        self.column_validation = None
        self.processed_at = None
        self.is_processed = False
        self.scheduling_dependencies = {}
        self.scheduling_results = {}
