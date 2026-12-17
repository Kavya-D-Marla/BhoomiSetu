"""Phase 2 AI delay-analysis and recommendation endpoints."""

from fastapi import APIRouter, HTTPException, status

from ..schemas.analysis_schema import (
    DelayedParcelsResponse,
    ParcelAnalysisResponse,
    ProjectAnalysisResponse,
    RecommendationsResponse,
)
from ..services.analysis_service import DelayAnalysisService
from ..services.llm_provider import build_llm_provider


class AnalysisRoutes:
    """Routes backed by the same process-local dataset store as Phase 1."""

    def __init__(self, dataset_store):
        self.dataset_store = dataset_store
        self.analysis_service = DelayAnalysisService(build_llm_provider())
        self.routes = APIRouter()
        self._register_routes()

    def _require_dataset(self) -> dict:
        if not self.dataset_store.is_processed or not self.dataset_store.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No dataset has been uploaded yet. Please upload a dataset first.",
            )
        return self.dataset_store.data

    def _register_routes(self) -> None:
        self.routes.add_api_route(
            "/analysis/parcel/{parcel_id}",
            self.analyze_parcel,
            methods=["POST"],
            response_model=ParcelAnalysisResponse,
            summary="Explain one parcel's ML delay prediction",
        )
        self.routes.add_api_route(
            "/analysis/project/{project_id}",
            self.analyze_project,
            methods=["POST"],
            response_model=ProjectAnalysisResponse,
            summary="Summarize ML delay predictions for a project",
        )
        self.routes.add_api_route(
            "/analysis/delayed-parcels",
            self.get_delayed_parcels,
            methods=["GET"],
            response_model=DelayedParcelsResponse,
            summary="List delayed parcels with explanations and recommendations",
        )
        self.routes.add_api_route(
            "/analysis/recommendations/{parcel_id}",
            self.get_recommendations,
            methods=["GET"],
            response_model=RecommendationsResponse,
            summary="Get recommendations for one parcel",
        )

    async def analyze_parcel(self, parcel_id: str) -> ParcelAnalysisResponse:
        result = self._require_dataset()
        parcel = result.get("parcels", {}).get(parcel_id)
        if parcel is None:
            return ParcelAnalysisResponse(
                success=False,
                message=f"Parcel '{parcel_id}' not found in the dataset.",
            )
        return ParcelAnalysisResponse(
            success=True,
            analysis=self.analysis_service.analyze_parcel(parcel),
        )

    async def analyze_project(self, project_id: str) -> ProjectAnalysisResponse:
        result = self._require_dataset()
        analysis = self.analysis_service.analyze_project(result, project_id)
        if analysis is None:
            return ProjectAnalysisResponse(
                success=False,
                message=f"Project '{project_id}' not found in the dataset.",
            )
        return ProjectAnalysisResponse(success=True, analysis=analysis)

    async def get_delayed_parcels(self) -> DelayedParcelsResponse:
        result = self._require_dataset()
        analyses = self.analysis_service.analyze_delayed_parcels(result)
        return DelayedParcelsResponse(
            success=True,
            delayed_parcels=analyses,
            count=len(analyses),
        )

    async def get_recommendations(self, parcel_id: str) -> RecommendationsResponse:
        result = self._require_dataset()
        parcel = result.get("parcels", {}).get(parcel_id)
        if parcel is None:
            return RecommendationsResponse(
                success=False,
                parcel_id=parcel_id,
                recommendations=[],
                message=f"Parcel '{parcel_id}' not found in the dataset.",
            )
        analysis = self.analysis_service.analyze_parcel(parcel)
        return RecommendationsResponse(
            success=True,
            parcel_id=analysis.parcel_id,
            project_id=analysis.project_id,
            recommendations=analysis.recommendations,
            priority=analysis.priority,
            suggested_department=analysis.suggested_department,
        )
