"""
Dataset API Routes for BhoomiSetu AI Module

Exposes REST endpoints:
- POST /api/ai/dataset/upload
- GET  /api/ai/dataset/summary
- GET  /api/ai/dataset/projects
- GET  /api/ai/dataset/project/{project_id}
- GET  /api/ai/dataset/parcel/{parcel_id}
"""

from datetime import datetime, timezone
from pathlib import Path
import re
import logging

from fastapi import APIRouter, UploadFile, File, HTTPException, status

from ..data_processing.dataset_loader import detect_data_sheet, ExcelLoaderError
from ..data_processing import data_cleaner as cleaner
from ..schemas.dataset_schema import (
    ColumnValidationResult,
    DatasetStats,
    DatasetUploadResponse,
    DatasetSummaryResponse,
    ProjectsListResponse,
    ProjectDetailsResponse,
    ParcelDetailsResponse,
    ValidationIssue,
)

logger = logging.getLogger(__name__)


class DatasetRoutes:
    """Dataset routes with injected dataset store."""

    def __init__(self, dataset_store, on_dataset_changed=None):
        self.dataset_store = dataset_store
        self.on_dataset_changed = on_dataset_changed
        self.routes = APIRouter()
        self._register_routes()

    def _register_routes(self):
        self.routes.add_api_route(
            "/dataset/upload", self.upload_dataset, methods=["POST"],
            response_model=DatasetUploadResponse,
            summary="Upload and process Excel dataset",
        )
        self.routes.add_api_route(
            "/dataset/summary", self.get_summary, methods=["GET"],
            response_model=DatasetSummaryResponse,
            summary="Get dataset summary statistics",
        )
        self.routes.add_api_route(
            "/dataset/projects", self.get_projects, methods=["GET"],
            response_model=ProjectsListResponse,
            summary="Get list of project IDs",
        )
        self.routes.add_api_route(
            "/dataset/project/{project_id}", self.get_project_details, methods=["GET"],
            response_model=ProjectDetailsResponse,
            summary="Get project details",
        )
        self.routes.add_api_route(
            "/dataset/parcel/{parcel_id}", self.get_parcel_details, methods=["GET"],
            response_model=ParcelDetailsResponse,
            summary="Get parcel details with landowners",
        )

    # ------------------------------------------------------------------
    # Helpers to convert cleaner output into response models
    # ------------------------------------------------------------------

    @staticmethod
    def _issue_to_model(item: dict) -> ValidationIssue:
        details = item.get("details")
        if details is None:
            details = {
                key: value
                for key, value in item.items()
                if key not in {"type", "message", "count", "details"}
            } or None
        return ValidationIssue(
            type=item.get("type", "info"),
            message=item.get("message", ""),
            count=item.get("count"),
            details=details,
        )

    @staticmethod
    def _warnings_to_models(warnings: list[dict]) -> list[ValidationIssue]:
        return [DatasetRoutes._issue_to_model(w) for w in warnings]

    @staticmethod
    def _stats_from_cleaner(cleaner_result: dict) -> DatasetStats:
        stats = cleaner_result.get("stats") or {}
        return DatasetStats(
            total_records=stats.get("total_records", 0),
            unique_projects=stats.get("unique_projects", 0),
            unique_parcels=stats.get("unique_parcels", 0),
            unique_landowners=stats.get("unique_landowners", 0),
            total_owner_parcel_records=stats.get("total_owner_parcel_records", 0),
            delayed_unique_parcels=stats.get("delayed_unique_parcels", 0),
            non_delayed_unique_parcels=stats.get("non_delayed_unique_parcels", 0),
            delay_reason_distribution=stats.get("delay_reason_distribution", {}),
        )

    # ------------------------------------------------------------------
    # Upload endpoint
    # ------------------------------------------------------------------

    async def upload_dataset(self, file: UploadFile = File(...)) -> DatasetUploadResponse:
        if not file.filename or not file.filename.lower().endswith(".xlsx"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                 detail="Only .xlsx Excel files are accepted.")

        try:
            file_content = await file.read()
        except Exception as e:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                 detail=f"Unable to read uploaded file: {e}")

        if not file_content:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                 detail="Uploaded file is empty.")

        # Preserve the original workbook for auditability.
        safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", Path(file.filename).name)
        upload_dir = Path(__file__).resolve().parents[2] / "data" / "uploads"
        upload_dir.mkdir(parents=True, exist_ok=True)
        stored_path = upload_dir / f"{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')}_{safe_name}"
        stored_path.write_bytes(file_content)

        # XLSX files are ZIP archives.
        if not file_content.startswith(b"PK"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                 detail="File does not appear to be a valid .xlsx Excel file.")

        try:
            df, sheet_metadata = detect_data_sheet(file_content, cleaner.REQUIRED_COLUMNS)
        except ExcelLoaderError as e:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                 detail=f"Could not load Excel file: {e}")

        # Column validation
        present = set(df.columns)
        missing_columns = [c for c in cleaner.REQUIRED_COLUMNS if c not in present]
        column_validation = ColumnValidationResult(
            required_columns=cleaner.REQUIRED_COLUMNS,
            missing_columns=missing_columns,
            present_columns=[c for c in cleaner.REQUIRED_COLUMNS if c in present],
            all_present=not missing_columns,
        )

        if missing_columns:
            return DatasetUploadResponse(
                success=False,
                message=f"Dataset upload failed: missing {len(missing_columns)} required column(s).",
                source_filename=file.filename,
                total_records=len(df),
                status="error",
                selected_sheet=sheet_metadata.get("sheet_name", ""),
                column_validation=column_validation,
                errors=[ValidationIssue(
                    type="missing_columns",
                    message=f"Missing required columns: {', '.join(missing_columns)}",
                )],
                warnings=[],
                stats=None,
                processed_at=datetime.now(timezone.utc).isoformat(),
            )

        # Validate and process
        result = cleaner.clean_and_validate_dataset(df, file.filename)
        status_value = result.get("status", "error")
        errors = [DatasetRoutes._issue_to_model(e) for e in result.get("errors", [])]
        warnings = DatasetRoutes._warnings_to_models(result.get("warnings", []))

        stats_model = None
        if status_value == "success":
            stats_model = DatasetRoutes._stats_from_cleaner(result)

        # Store dataset in the in-memory store
        if status_value == "success":
            self.dataset_store.set_dataset(
                result,
                file.filename,
                errors,
                warnings,
                stats_model,
                column_validation,
            )
            if self.on_dataset_changed is not None:
                self.on_dataset_changed()
            notification_store = getattr(self.dataset_store, "notification_store", None)
            # Preserve database-backed notification history across dataset uploads;
            # only clear the legacy process-local draft store used by the no-DB adapter.
            if notification_store is not None and hasattr(notification_store, "drafts"):
                notification_store.clear()

        return DatasetUploadResponse(
            success=(status_value == "success"),
            message=(
                f"Dataset uploaded and processed successfully: "
                f"{stats_model.unique_parcels if stats_model else 0} unique parcels, "
                f"{stats_model.unique_projects if stats_model else 0} projects."
                if status_value == "success"
                else "Dataset upload failed validation."
            ),
            source_filename=file.filename,
            total_records=result.get("total_records", len(df)),
            status=status_value,
            selected_sheet=sheet_metadata.get("sheet_name", ""),
            column_validation=column_validation,
            errors=errors,
            warnings=warnings,
            stats=stats_model,
            processed_at=datetime.now(timezone.utc).isoformat(),
        )

    # ------------------------------------------------------------------
    # Summary endpoint
    # ------------------------------------------------------------------

    async def get_summary(self) -> DatasetSummaryResponse:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND,
                                 detail="No dataset has been uploaded yet. Please upload a dataset first.")

        result = self.dataset_store.data
        stats = DatasetRoutes._stats_from_cleaner(result)
        warnings = DatasetRoutes._warnings_to_models(result.get("warnings", []))

        return DatasetSummaryResponse(
            success=True,
            stats=stats,
            validation_warnings=warnings,
            source_filename=self.dataset_store.source_filename,
        )

    # ------------------------------------------------------------------
    # Projects list endpoint
    # ------------------------------------------------------------------

    async def get_projects(self) -> ProjectsListResponse:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND,
                                 detail="No dataset has been uploaded yet. Please upload a dataset first.")

        projects = cleaner.get_all_projects(self.dataset_store.data)
        return ProjectsListResponse(success=True, projects=projects, count=len(projects))

    # ------------------------------------------------------------------
    # Project details endpoint
    # ------------------------------------------------------------------

    async def get_project_details(self, project_id: str) -> ProjectDetailsResponse:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND,
                                 detail="No dataset has been uploaded yet. Please upload a dataset first.")

        project_summary = cleaner.get_project_summary(self.dataset_store.data, project_id)
        if project_summary is None:
            return ProjectDetailsResponse(
                success=False,
                project=None,
                message=f"Project '{project_id}' not found in the dataset.",
            )

        from ..schemas.dataset_schema import ProjectSummary as ProjectSummaryModel
        project_model = ProjectSummaryModel(
            project_id=project_summary["project_id"],
            unique_parcel_count=project_summary.get("unique_parcel_count", 0),
            unique_landowner_count=project_summary.get("unique_landowner_count", 0),
            delayed_parcel_count=project_summary.get("delayed_parcel_count", 0),
            non_delayed_parcel_count=project_summary.get("non_delayed_parcel_count", 0),
            total_owner_parcel_records=project_summary.get("total_owner_parcel_records", 0),
            delay_reason_distribution=project_summary.get("reason_distribution", {}),
            parcel_details=project_summary.get("parcel_details", []),
        )
        return ProjectDetailsResponse(success=True, project=project_model)

    # ------------------------------------------------------------------
    # Parcel details endpoint
    # ------------------------------------------------------------------

    async def get_parcel_details(self, parcel_id: str) -> ParcelDetailsResponse:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND,
                                 detail="No dataset has been uploaded yet. Please upload a dataset first.")

        parcel_details = cleaner.get_parcel_details(self.dataset_store.data, parcel_id)
        if parcel_details is None:
            return ParcelDetailsResponse(
                success=False,
                parcel=None,
                message=f"Parcel '{parcel_id}' not found in the dataset.",
            )

        from ..schemas.dataset_schema import ParcelDetail as ParcelDetailModel
        parcel_record = self.dataset_store.data["parcels"][parcel_id]
        parcel_model = ParcelDetailModel(
            parcel_id=parcel_details["parcel_id"],
            project_id=parcel_details.get("project_id"),
            has_delay=parcel_details["is_delayed"],
            delay_reasons=parcel_details.get("delay_reasons", []),
            delay_time_days=parcel_details.get("delay_days"),
            landowners=parcel_details.get("landowners", []),
            landowner_count=parcel_details.get("landowner_count", 0),
            inconsistent_prediction=parcel_record.get("inconsistent", False),
        )
        return ParcelDetailsResponse(success=True, parcel=parcel_model)
