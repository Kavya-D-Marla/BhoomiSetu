"""Phase 3 dependency-based acquisition scheduling endpoints."""

from fastapi import APIRouter, HTTPException, status

from ..schemas.scheduling_schema import (
    CriticalPathResponse,
    DependencyResponse,
    DependencyScheduleInput,
    NormalizedActivity,
    ScheduleResponse,
)
from ..services.scheduling_service import (
    ScheduleValidationError,
    calculate_schedule,
    normalize_activities,
    topological_sort,
)


class SchedulingRoutes:
    """CPM routes backed by the Phase 1 process-local dataset store."""

    def __init__(self, dataset_store):
        self.dataset_store = dataset_store
        self.routes = APIRouter()
        self._register_routes()

    def _register_routes(self) -> None:
        self.routes.add_api_route(
            "/scheduling/{project_id}/dependencies",
            self.upsert_dependencies,
            methods=["POST"],
            response_model=DependencyResponse,
            summary="Add or replace a project's officer-supplied dependencies",
        )
        self.routes.add_api_route(
            "/scheduling/{project_id}/dependencies",
            self.get_dependencies,
            methods=["GET"],
            response_model=DependencyResponse,
            summary="Get a project's dependency structure",
        )
        self.routes.add_api_route(
            "/scheduling/{project_id}/calculate",
            self.calculate_project_schedule,
            methods=["POST"],
            response_model=ScheduleResponse,
            summary="Calculate a project acquisition schedule with CPM",
        )
        self.routes.add_api_route(
            "/scheduling/{project_id}/results",
            self.get_schedule_results,
            methods=["GET"],
            response_model=ScheduleResponse,
            summary="Get the calculated project schedule",
        )
        self.routes.add_api_route(
            "/scheduling/{project_id}/critical-path",
            self.get_critical_path,
            methods=["GET"],
            response_model=CriticalPathResponse,
            summary="Get the project's critical path",
        )

    def _require_dataset(self) -> dict:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No dataset has been uploaded yet. Please upload a dataset first.",
            )
        return self.dataset_store.data

    def _require_project(self, project_id: str) -> dict:
        result = self._require_dataset()
        if project_id not in result.get("projects", {}):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Project '{project_id}' not found in the uploaded dataset.",
            )
        return result

    @staticmethod
    def _validation_detail(exc: ScheduleValidationError) -> list[dict]:
        return [warning.model_dump() for warning in exc.warnings]

    async def upsert_dependencies(
        self,
        project_id: str,
        payload: DependencyScheduleInput,
    ) -> DependencyResponse:
        result = self._require_project(project_id)
        if payload.project_id != project_id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Payload project_id '{payload.project_id}' does not match URL project_id '{project_id}'.",
            )
        try:
            activities, warnings = normalize_activities(project_id, payload.activities, result)
            # Validate predecessor IDs and cycles before replacing the stored graph.
            topological_sort(activities)
        except ScheduleValidationError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "message": "Dependency definition rejected; the existing definition was not changed.",
                    "warnings": self._validation_detail(exc),
                },
            ) from exc

        normalized_payload = [activity.model_dump() for activity in activities]
        if hasattr(self.dataset_store, "save_scheduling_dependencies"):
            self.dataset_store.save_scheduling_dependencies(project_id, normalized_payload)
        else:
            self.dataset_store.scheduling_dependencies[project_id] = normalized_payload
            self.dataset_store.scheduling_results.pop(project_id, None)
        return DependencyResponse(
            success=True,
            project_id=project_id,
            activities=activities,
            scheduling_warnings=warnings,
            message="Dependency definition stored. Calculate the schedule to produce CPM dates.",
        )

    async def get_dependencies(self, project_id: str) -> DependencyResponse:
        self._require_project(project_id)
        stored = self.dataset_store.scheduling_dependencies.get(project_id)
        if stored is None:
            return DependencyResponse(
                success=False,
                project_id=project_id,
                message="No dependency definition has been supplied for this project.",
            )
        activities = [NormalizedActivity.model_validate(activity) for activity in stored]
        return DependencyResponse(success=True, project_id=project_id, activities=activities)

    async def calculate_project_schedule(self, project_id: str) -> ScheduleResponse:
        self._require_project(project_id)
        stored = self.dataset_store.scheduling_dependencies.get(project_id)
        if stored is None:
            return ScheduleResponse(
                success=False,
                project_id=project_id,
                message="No dependency definition has been supplied for this project.",
            )
        activities = [NormalizedActivity.model_validate(activity) for activity in stored]
        try:
            schedule = calculate_schedule(project_id, activities)
        except ScheduleValidationError as exc:
            # Stored dependencies are validated on write, but revalidate here so
            # a future persistence layer cannot bypass schedule safety checks.
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "message": "Schedule calculation rejected.",
                    "warnings": self._validation_detail(exc),
                },
            ) from exc
        if hasattr(self.dataset_store, "save_scheduling_result"):
            self.dataset_store.save_scheduling_result(project_id, schedule.model_dump())
        else:
            self.dataset_store.scheduling_results[project_id] = schedule.model_dump()
        return ScheduleResponse(
            success=True,
            project_id=project_id,
            result=schedule,
            scheduling_warnings=schedule.scheduling_warnings,
        )

    async def get_schedule_results(self, project_id: str) -> ScheduleResponse:
        self._require_project(project_id)
        stored = self.dataset_store.scheduling_results.get(project_id)
        if stored is None:
            return ScheduleResponse(
                success=False,
                project_id=project_id,
                message="No calculated schedule exists for this project.",
            )
        return ScheduleResponse(
            success=True,
            project_id=project_id,
            result=stored,
            scheduling_warnings=stored.get("scheduling_warnings", []),
        )

    async def get_critical_path(self, project_id: str) -> CriticalPathResponse:
        self._require_project(project_id)
        stored = self.dataset_store.scheduling_results.get(project_id)
        if stored is None:
            return CriticalPathResponse(
                success=False,
                project_id=project_id,
                message="No calculated schedule exists for this project.",
            )
        return CriticalPathResponse(
            success=True,
            project_id=project_id,
            critical_path=stored.get("critical_path", []),
            critical_path_duration_days=stored.get("critical_path_duration_days"),
            total_estimated_acquisition_duration_days=stored.get(
                "total_estimated_acquisition_duration_days"
            ),
        )
