"""Phase 5 PDF and Excel report download endpoints."""

from fastapi import APIRouter, HTTPException, status
from fastapi.responses import StreamingResponse

from ..schemas.report_schema import ReportRequest
from ..services.report_exporters import build_excel, build_pdf
from ..services.report_service import ReportNotFoundError, ReportService


class ReportRoutes:
    """Report routes using the existing dataset, analysis, and schedule stores."""

    def __init__(self, dataset_store):
        self.report_service = ReportService(dataset_store)
        self.routes = APIRouter()
        self._register_routes()

    def _register_routes(self) -> None:
        self.routes.add_api_route(
            "/reports/project/{project_id}/pdf",
            self.project_pdf,
            methods=["POST"],
            response_class=StreamingResponse,
            summary="Download a project PDF report",
        )
        self.routes.add_api_route(
            "/reports/project/{project_id}/excel",
            self.project_excel,
            methods=["POST"],
            response_class=StreamingResponse,
            summary="Download a project Excel report",
        )
        self.routes.add_api_route(
            "/reports/parcel/{parcel_id}/pdf",
            self.parcel_pdf,
            methods=["POST"],
            response_class=StreamingResponse,
            summary="Download a parcel PDF report",
        )
        self.routes.add_api_route(
            "/reports/parcel/{parcel_id}/excel",
            self.parcel_excel,
            methods=["POST"],
            response_class=StreamingResponse,
            summary="Download a parcel Excel report",
        )

    @staticmethod
    def _request_or_400(request: ReportRequest) -> ReportRequest:
        if request.include_contact_details and not request.contact_authorized:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Contact details require explicit authorization.",
            )
        return request

    @staticmethod
    def _not_found(exc: ReportNotFoundError) -> HTTPException:
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))

    async def project_pdf(self, project_id: str, request: ReportRequest) -> StreamingResponse:
        try:
            report = self.report_service.project_report(project_id, self._request_or_400(request))
        except ReportNotFoundError as exc:
            raise self._not_found(exc) from exc
        output = build_pdf(report)
        return StreamingResponse(
            output,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="bhoomisetu_project_{project_id}.pdf"'},
        )

    async def project_excel(self, project_id: str, request: ReportRequest) -> StreamingResponse:
        try:
            report = self.report_service.project_report(project_id, self._request_or_400(request))
        except ReportNotFoundError as exc:
            raise self._not_found(exc) from exc
        output = build_excel(report)
        return StreamingResponse(
            output,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="bhoomisetu_project_{project_id}.xlsx"'},
        )

    async def parcel_pdf(self, parcel_id: str, request: ReportRequest) -> StreamingResponse:
        try:
            report = self.report_service.parcel_report(parcel_id, self._request_or_400(request))
        except ReportNotFoundError as exc:
            raise self._not_found(exc) from exc
        output = build_pdf(report)
        return StreamingResponse(
            output,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="bhoomisetu_parcel_{parcel_id}.pdf"'},
        )

    async def parcel_excel(self, parcel_id: str, request: ReportRequest) -> StreamingResponse:
        try:
            report = self.report_service.parcel_report(parcel_id, self._request_or_400(request))
        except ReportNotFoundError as exc:
            raise self._not_found(exc) from exc
        output = build_excel(report)
        return StreamingResponse(
            output,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="bhoomisetu_parcel_{parcel_id}.xlsx"'},
        )
