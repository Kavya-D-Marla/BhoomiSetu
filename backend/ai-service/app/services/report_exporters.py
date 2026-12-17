"""PDF and Excel renderers for grounded Phase 5 report models."""

from __future__ import annotations

from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    Flowable,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)


class ReportExportError(ValueError):
    """Raised when a report cannot be rendered."""


def _excel_value(value: Any) -> Any:
    if isinstance(value, (list, tuple)):
        return ", ".join(_display(item) for item in value)
    if isinstance(value, dict):
        return _display(value)
    return value


def _display(value: Any) -> str:
    if value is None:
        return "Not available"
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, list):
        return ", ".join(_display(item) for item in value) if value else "None"
    if isinstance(value, dict):
        return "; ".join(f"{key}: {_display(item)}" for key, item in value.items()) if value else "None"
    return str(value)


def _table_data(rows: list[dict[str, Any]], columns: list[tuple[str, str]]) -> list[list[str]]:
    return [[header for _, header in columns]] + [
        [_display(row.get(key)) for key, _ in columns] for row in rows
    ]


def _sheet_from_rows(
    workbook: Workbook,
    title: str,
    rows: list[dict[str, Any]],
    columns: list[tuple[str, str]],
) -> None:
    sheet = workbook.create_sheet(title[:31])
    headers = [header for _, header in columns]
    sheet.append(headers)
    for row in rows:
        sheet.append([_excel_value(row.get(key)) for key, _ in columns])
    header_fill = PatternFill("solid", fgColor="1F4E78")
    for cell in sheet[1]:
        cell.font = Font(color="FFFFFF", bold=True)
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    sheet.freeze_panes = "A2"
    for column_index, (key, header) in enumerate(columns, start=1):
        values = [header] + [str(row.get(key) or "") for row in rows]
        width = min(max(len(value) for value in values) + 2, 55)
        sheet.column_dimensions[get_column_letter(column_index)].width = max(width, 12)
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)


def build_excel(report: dict[str, Any]) -> BytesIO:
    workbook = Workbook()
    default = workbook.active
    workbook.remove(default)

    summary = report["summary"].copy()
    reason_distribution = summary.pop("delay_reason_distribution", {})
    summary_rows = [{"metric": key, "value": value} for key, value in summary.items()]
    summary_rows.extend(
        {"metric": f"delay_reason:{reason}", "value": count}
        for reason, count in reason_distribution.items()
    )
    _sheet_from_rows(
        workbook,
        "Project Summary",
        summary_rows,
        [("metric", "Metric"), ("value", "Value")],
    )

    _sheet_from_rows(
        workbook,
        "Parcel Details",
        report.get("parcels", []),
        [
            ("project_id", "Project ID"),
            ("parcel_id", "Parcel ID"),
            ("landowner_count", "Landowner Count"),
            ("is_delayed", "ML Delayed"),
            ("predicted_delay_days", "ML Predicted Delay Days"),
            ("ml_delay_reasons", "ML Delay Reasons"),
            ("prediction_consistency", "Prediction Consistency"),
            ("ai_explanation", "AI Explanation"),
        ],
    )
    _sheet_from_rows(
        workbook,
        "Landowner Details",
        report.get("landowners", []),
        [
            ("project_id", "Project ID"),
            ("parcel_id", "Parcel ID"),
            ("landowner_id", "Landowner ID"),
            ("landowner_name", "Landowner Name"),
            ("owner_sequence_in_parcel", "Owner Sequence"),
            ("phone_number", "Phone Number"),
            ("email", "Email"),
            ("address", "Address"),
        ] if report.get("contact_details_included") else [
            ("project_id", "Project ID"),
            ("parcel_id", "Parcel ID"),
            ("landowner_id", "Landowner ID"),
            ("landowner_name", "Landowner Name"),
            ("owner_sequence_in_parcel", "Owner Sequence"),
        ],
    )

    delay_rows = []
    for analysis in report.get("delay_analysis", []):
        delay_rows.append({
            "parcel_id": analysis.get("parcel_id"),
            "predicted_delay_days": analysis.get("predicted_delay_days"),
            "ml_delay_reasons": " | ".join(analysis.get("ml_delay_reasons", [])),
            "prediction_consistency": analysis.get("prediction_consistency"),
            "ai_explanation": analysis.get("ai_explanation"),
            "data_quality_warnings": " | ".join(analysis.get("data_quality_warnings", [])),
        })
    _sheet_from_rows(
        workbook,
        "Delay Analysis",
        delay_rows,
        [
            ("parcel_id", "Parcel ID"),
            ("predicted_delay_days", "ML Predicted Delay Days"),
            ("ml_delay_reasons", "ML Delay Reasons"),
            ("prediction_consistency", "Prediction Consistency"),
            ("ai_explanation", "AI Explanation"),
            ("data_quality_warnings", "Data Quality Warnings"),
        ],
    )

    _sheet_from_rows(
        workbook,
        "Recommendations",
        report.get("recommendations", []),
        [
            ("issue", "Issue"),
            ("action", "Suggested Action"),
            ("explanation", "Explanation"),
            ("suggested_department", "Suggested Department"),
            ("priority", "Priority"),
            ("human_approval_required", "Human Approval Required"),
        ],
    )

    schedule = report.get("scheduling")
    if schedule:
        activity_rows = schedule.get("activities", [])
        _sheet_from_rows(
            workbook,
            "Scheduling Activities",
            activity_rows,
            [
                ("activity_id", "Activity ID"),
                ("activity_name", "Activity Name"),
                ("parcel_id", "Parcel ID"),
                ("duration_days", "Duration Days"),
                ("depends_on", "Dependencies"),
                ("earliest_start", "Earliest Start"),
                ("earliest_finish", "Earliest Finish"),
                ("latest_start", "Latest Start"),
                ("latest_finish", "Latest Finish"),
                ("total_float", "Float / Slack"),
                ("is_critical", "Critical Activity"),
            ],
        )
        _sheet_from_rows(
            workbook,
            "Critical Path",
            [{
                "critical_path": " -> ".join(schedule.get("critical_path", [])),
                "critical_path_duration_days": schedule.get("critical_path_duration_days"),
                "total_estimated_acquisition_duration_days": schedule.get("total_estimated_acquisition_duration_days"),
                "parallel_activities": _display(schedule.get("activities_that_can_proceed_simultaneously")),
            }],
            [
                ("critical_path", "Critical Path"),
                ("critical_path_duration_days", "Critical Path Duration Days"),
                ("total_estimated_acquisition_duration_days", "Total Estimated Acquisition Duration Days"),
                ("parallel_activities", "Activities That Can Proceed Simultaneously"),
            ],
        )

    output = BytesIO()
    workbook.save(output)
    output.seek(0)
    return output


class NumberedCanvas(Flowable):
    """Marker used by the PDF canvas callback; kept as a documented type."""

    def draw(self):
        return None


def build_pdf(report: dict[str, Any]) -> BytesIO:
    output = BytesIO()
    document = SimpleDocTemplate(
        output,
        pagesize=A4,
        rightMargin=0.55 * inch,
        leftMargin=0.55 * inch,
        topMargin=0.6 * inch,
        bottomMargin=0.55 * inch,
        title=f"BhoomiSetu {report['report_type'].title()} Report",
        author="BhoomiSetu AI Service",
    )
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="ReportTitle", parent=styles["Title"], alignment=TA_CENTER, textColor=colors.HexColor("#1F4E78")))
    styles.add(ParagraphStyle(name="Small", parent=styles["BodyText"], fontSize=8, leading=10))
    story: list[Any] = []
    project_id = report.get("project_id") or "Not available"
    title = f"BhoomiSetu {report['report_type'].title()} Report"
    story.extend([
        Paragraph(title, styles["ReportTitle"]),
        Spacer(1, 8),
        Paragraph(f"<b>Project ID:</b> {_display(project_id)}", styles["BodyText"]),
        Paragraph(f"<b>Parcel ID:</b> {_display(report.get('parcel_id'))}", styles["BodyText"]) if report["report_type"] == "parcel" else Spacer(1, 1),
        Paragraph(f"<b>Generated:</b> {_display(report['generated_at'].isoformat())}", styles["Small"]),
        Spacer(1, 14),
    ])

    story.append(Paragraph("Summary", styles["Heading2"]))
    summary_rows = [["Metric", "Value"]] + [[key.replace("_", " ").title(), _display(value)] for key, value in report["summary"].items()]
    story.append(_styled_table(summary_rows, widths=[2.8 * inch, 3.8 * inch]))
    story.append(Spacer(1, 10))

    if report.get("parcels"):
        story.append(Paragraph("Parcel-Level Information", styles["Heading2"]))
        parcel_columns = [
            ("parcel_id", "Parcel"),
            ("landowner_count", "Owners"),
            ("is_delayed", "ML Delayed"),
            ("predicted_delay_days", "Delay Days"),
            ("ml_delay_reasons", "ML Reasons"),
            ("prediction_consistency", "Consistency"),
        ]
        story.append(_styled_table(_table_data(report["parcels"], parcel_columns), repeat_rows=1))
        story.append(Spacer(1, 10))

    story.append(Paragraph("Delay Analysis and Recommendations", styles["Heading2"]))
    for analysis in report.get("delay_analysis", []):
        story.append(Paragraph(
            f"<b>{analysis.get('parcel_id')}</b>: {_display(analysis.get('ai_explanation'))}",
            styles["Small"],
        ))
        for recommendation in analysis.get("recommendations", []):
            story.append(Paragraph(
                f"Recommendation: {_display(recommendation.get('action'))} "
                f"(Department: {_display(recommendation.get('suggested_department'))}; "
                f"Priority: {_display(recommendation.get('priority'))})",
                styles["Small"],
            ))
        story.append(Spacer(1, 5))

    schedule = report.get("scheduling")
    story.append(Paragraph("Scheduling Information", styles["Heading2"]))
    if not schedule:
        story.append(Paragraph("Scheduling information is unavailable because no calculated schedule exists for this project.", styles["BodyText"]))
    else:
        story.append(Paragraph(
            f"Estimated acquisition duration: {_display(schedule.get('total_estimated_acquisition_duration_days'))} days. "
            f"Critical path: {_display(schedule.get('critical_path'))}.",
            styles["BodyText"],
        ))
        activity_columns = [
            ("activity_id", "ID"),
            ("activity_name", "Activity"),
            ("parcel_id", "Parcel"),
            ("duration_days", "Duration"),
            ("depends_on", "Depends On"),
            ("earliest_start", "ES"),
            ("earliest_finish", "EF"),
            ("latest_start", "LS"),
            ("latest_finish", "LF"),
            ("total_float", "Float"),
            ("is_critical", "Critical"),
        ]
        story.append(Spacer(1, 6))
        story.append(_styled_table(_table_data(schedule.get("activities", []), activity_columns), repeat_rows=1))
    story.append(Spacer(1, 8))
    story.append(Paragraph(
        "ML delay values and reasons are predictions supplied by the ML dataset. "
        "AI explanations and recommendations are advisory. "
        "The schedule estimates land acquisition only and is not a highway construction completion estimate.",
        styles["Small"],
    ))

    document.build(story, onFirstPage=_footer, onLaterPages=_footer)
    output.seek(0)
    return output


def _styled_table(data: list[list[str]], widths: list[float] | None = None, repeat_rows: int = 0) -> Table:
    table = Table(data, colWidths=widths, repeatRows=repeat_rows)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1F4E78")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 7),
        ("LEADING", (0, 0), (-1, -1), 9),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#B7C9D6")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#EDF3F7")]),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ]))
    return table


def _footer(canvas, document) -> None:
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#52606D"))
    canvas.drawString(document.leftMargin, 0.3 * inch, "BhoomiSetu AI Service")
    canvas.drawRightString(A4[0] - document.rightMargin, 0.3 * inch, f"Page {canvas.getPageNumber()}")
    canvas.restoreState()
