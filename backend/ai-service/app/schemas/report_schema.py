"""Request schemas for Phase 5 report generation."""

from pydantic import BaseModel, ConfigDict


class ReportRequest(BaseModel):
    """Report options shared by PDF and Excel endpoints.

    Contact data requires both explicit request and explicit authorization.
    The default is privacy-safe and excludes phone, email, and address fields.
    """

    model_config = ConfigDict(extra="forbid")

    include_contact_details: bool = False
    contact_authorized: bool = False
