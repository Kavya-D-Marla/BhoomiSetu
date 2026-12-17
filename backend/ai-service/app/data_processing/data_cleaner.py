"""
Excel Dataset Cleaner and Validator for BhoomiSetu AI Module

Responsible for validating and cleaning the raw dataset loaded from Excel,
then building processed domain structures (parcels, landowners, projects).

Key business rules:
1. Multiple landowners can belong to one parcel.
2. One parcel can appear in multiple rows (one row per landowner).
3. The same parcel-level delay may repeat across its landowner rows.
4. reason = None means no predicted delay.
5. A populated reason means a delay is predicted.
6. delay_time is the delay duration in days.
7. Multiple reasons may be separated by the '|' character.

Critical errors (dataset rejected):
- Missing required columns
- Rows with missing parcel_id, landowner_id, or project_id
- Rows with invalid delay_time values
- Rows with negative delay durations

Non-critical warnings (dataset still processed):
- Duplicate records
- Missing contact details (phone_number, email, address)
- reason=None but delay_time > 0
- reason present but delay_time missing/invalid
- Parcels with inconsistent delay predictions across owner rows
- Missing delay information for delayed parcels
"""

import logging
from typing import Any, Optional

import pandas as pd

logger = logging.getLogger(__name__)

# The 10 required columns for the AI dataset
REQUIRED_COLUMNS = [
    "landowner_id",
    "parcel_id",
    "project_id",
    "landowner_name",
    "phone_number",
    "email",
    "address",
    "owner_sequence_in_parcel",
    "reason",
    "delay_time",
]

# Contact detail columns (non-critical)
CONTACT_COLUMNS = ["phone_number", "email", "address"]

# Null-like string values that should be treated as missing
NULL_STRINGS = {"", "nan", "null", "none", "n/a", "-", "na"}

REQUIRED_ID_COLUMNS = ["parcel_id", "landowner_id", "project_id"]


class DatasetValidationError(Exception):
    """Raised when dataset validation fails critically."""
    pass


# ---------------------------------------------------------------------------
# Row-level helpers
# ---------------------------------------------------------------------------

def is_missing(value: Any) -> bool:
    """Check if a value should be considered missing/null."""
    if value is None:
        return True
    try:
        if pd.isna(value):
            return True
    except (TypeError, ValueError):
        pass
    if isinstance(value, str) and value.strip().lower() in NULL_STRINGS:
        return True
    return False


def normalize_text(value: Any) -> Optional[str]:
    """Normalize a text value to a cleaned string or None if missing."""
    if is_missing(value):
        return None
    return str(value).strip()


def parse_delay_time(value: Any) -> tuple[Optional[float], bool]:
    """Parse delay_time into (float, is_valid).

    Returns (None, True) if missing. Returns (None, False) if present
    but not a valid number.
    """
    if is_missing(value):
        return None, True
    try:
        # Handle strings like "5", "5.5", numeric already
        numeric = float(value)
        if numeric != numeric:  # NaN check
            return None, False
        return numeric, True
    except (ValueError, TypeError):
        return None, False


def split_reasons(reason: Optional[str]) -> list[str]:
    """Split multiple reasons separated by '|' into individual reason strings."""
    if not reason:
        return []
    return [r.strip() for r in str(reason).split("|") if r.strip()]


# ---------------------------------------------------------------------------
# Dataset cleaning and validation
# ---------------------------------------------------------------------------

def clean_and_validate_dataset(df: pd.DataFrame, source_filename: str = "unknown.xlsx") -> dict[str, Any]:
    """Validate the raw DataFrame and build processed domain structures.

    Returns a dict with:
      - status: "success" | "error"
      - records: list of normalized record dicts (only when status == "success")
      - parcels: dict[parcel_id] -> ParcelInfo dict
      - landowners: dict[landowner_id] -> LandownerInfo dict
      - projects: dict[project_id] -> ProjectInfo dict
      - stats: summary statistics
      - errors: list of critical error dicts
      - warnings: list of warning dicts
      - source_filename: str
    """
    # 1. Check required columns
    columns = [str(col).strip().lower() for col in df.columns]
    missing_columns = [col for col in REQUIRED_COLUMNS if col not in columns]
    if missing_columns:
        return {
            "status": "error",
            "errors": [{
                "type": "missing_columns",
                "message": f"Missing required columns: {', '.join(missing_columns)}",
                "missing_columns": missing_columns,
            }],
            "warnings": [],
            "records": [],
            "parcels": {},
            "landowners": {},
            "projects": {},
            "stats": None,
            "source_filename": source_filename,
        }

    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    records: list[dict[str, Any]] = []

    # 2. Iterate rows, normalize and validate
    for idx, row in df.iterrows():
        # Normalize row values via normalized columns
        row_data: dict[str, Any] = {}
        for col in REQUIRED_COLUMNS:
            # find original column matching normalized name
            orig_col = next((c for c in df.columns if str(c).strip().lower() == col), None)
            row_data[col] = row[orig_col] if orig_col is not None else None

        # --- Critical ID validation ---
        parcel_id = normalize_text(row_data["parcel_id"])
        landowner_id = normalize_text(row_data["landowner_id"])
        project_id = normalize_text(row_data["project_id"])

        row_errors: list[str] = []
        if parcel_id is None:
            row_errors.append("parcel_id")
        if landowner_id is None:
            row_errors.append("landowner_id")
        if project_id is None:
            row_errors.append("project_id")

        # --- Delay validation ---
        delay_raw = row_data["delay_time"]
        delay_parsed, delay_valid = parse_delay_time(delay_raw)
        if not delay_valid:
            row_errors.append("delay_time")

        reason = normalize_text(row_data["reason"])
        # reason_delay consistency:
        # - if reason is None but delay_time > 0 -> warning (flag for review)
        # - if reason present but delay invalid -> warning
        if reason is None and delay_parsed is not None and delay_parsed > 0:
            warnings.append({
                "type": "reason_delay_inconsistency",
                "message": f"Row {idx}: reason is None but delay_time is {delay_parsed}",
            })
        if reason is not None and delay_parsed is None:
            warnings.append({
                "type": "reason_delay_inconsistency",
                "message": f"Row {idx}: reason is present but delay_time is missing or invalid",
            })
        if delay_valid and delay_parsed is not None and delay_parsed < 0:
            row_errors.append("delay_time")  # negative delay is critical

        if row_errors:
            errors.append({
                "type": "missing_required_ids" if any(e in ("parcel_id", "landowner_id", "project_id") for e in row_errors)
                       else "invalid_delay_time",
                "message": f"Row {idx}: missing or invalid {', '.join(set(row_errors))}",
                "row": idx,
            })
            continue

        # --- Duplicate detection (full row duplicates) ---
        # (handled below using record list)

        record = {
            "parcel_id": parcel_id,
            "landowner_id": landowner_id,
            "project_id": project_id,
            "landowner_name": normalize_text(row_data["landowner_name"]),
            "phone_number": normalize_text(row_data["phone_number"]),
            "email": normalize_text(row_data["email"]),
            "address": normalize_text(row_data["address"]),
            "owner_sequence_in_parcel": normalize_text(row_data["owner_sequence_in_parcel"]),
            "reason": reason,
            "delay_time": delay_parsed if (delay_valid and delay_parsed is not None) else None,
            "is_delayed": reason is not None,
            "row_index": idx,
        }
        records.append(record)

    # 3. Duplicate detection. Preserve duplicate rows in the processed result so
    # callers can audit the original upload; uniqueness is handled at parcel and
    # landowner aggregation layers rather than by silently dropping records.
    seen: set[tuple] = set()
    duplicate_count = 0
    for rec in records:
        key = tuple(str(rec.get(col)) for col in REQUIRED_COLUMNS)
        if key in seen:
            duplicate_count += 1
        seen.add(key)
    if duplicate_count > 0:
        warnings.append({
            "type": "duplicate_records",
            "message": f"Found {duplicate_count} duplicate record(s); duplicates were preserved for auditability.",
            "count": duplicate_count,
        })

    if errors:
        return {
            "status": "error",
            "errors": errors,
            "warnings": warnings,
            "records": [],
            "parcels": {},
            "landowners": {},
            "projects": {},
            "stats": None,
            "total_records": len(df),
            "source_filename": source_filename,
        }

    # 4. Contact validation (non-critical warnings)
    # Keep every valid row, including exact duplicates.
    processed_records = records
    for rec in processed_records:
        missing_contacts = [c for c in CONTACT_COLUMNS if is_missing(rec[c])]
        if missing_contacts:
            warnings.append({
                "type": "missing_contact_details",
                "message": f"Landowner {rec['landowner_id']} missing contact fields: {', '.join(missing_contacts)}",
                "landowner_id": rec["landowner_id"],
            })

    # 5. Build parcel groups
    parcels = build_parcel_groups(processed_records)

    # Flag inconsistent parcel-level predictions
    for parcel_id, parcel in parcels.items():
        if parcel.get("inconsistent"):
            warnings.append({
                "type": "inconsistent_parcel_predictions",
                "message": f"Parcel {parcel_id} has inconsistent delay predictions across its landowner rows.",
            })

    # 6. Build landowner groups
    landowners = build_landowner_groups(processed_records)

    # 7. Build project groups
    projects = build_project_groups(processed_records, parcels, landowners)

    # 8. Build stats
    stats = build_dataset_stats(processed_records, parcels)

    return {
        "status": "success",
        "errors": [],
        "warnings": warnings,
        "records": processed_records,
        "parcels": parcels,
        "landowners": landowners,
        "projects": projects,
        "stats": stats,
        "total_records": len(df),
        "source_filename": source_filename,
    }


# ---------------------------------------------------------------------------
# Parcel processing
# ---------------------------------------------------------------------------

def build_parcel_groups(records: list[dict]) -> dict[str, dict]:
    """Group records by parcel_id.

    Each parcel group contains:
      - parcel_id
      - project_id (from records)
      - records: list of landowner records
      - is_delayed: bool (any record has a reason)
      - delay_days: Optional[float] (common delay value if consistent)
      - delay_values: set of distinct delay values (for inconsistency detection)
      - reasons: set of all distinct reasons (split from '|' separated)
      - landowners: list of landowner ids
      - inconsistent: bool (rows disagree on delay/reason)
    """
    grouped: dict[str, list[dict]] = {}
    for rec in records:
        grouped.setdefault(rec["parcel_id"], []).append(rec)

    parcels: dict[str, dict] = {}
    for parcel_id, parcel_records in grouped.items():
        project_ids = {rec["project_id"] for rec in parcel_records}
        project_id = next(iter(project_ids)) if len(project_ids) == 1 else None

        is_delayed = any(rec["is_delayed"] for rec in parcel_records)

        # Collect delay values and reasons
        delay_values: set[float] = set()
        reasons: set[str] = set()
        for rec in parcel_records:
            if rec["delay_time"] is not None:
                delay_values.add(rec["delay_time"])
            if rec["reason"] is not None:
                reasons.update(split_reasons(rec["reason"]))

        # A parcel is inconsistent when owner rows disagree on delay duration,
        # or when some rows predict a delay while others explicitly predict none.
        has_delayed_row = any(rec["is_delayed"] for rec in parcel_records)
        has_non_delayed_row = any(not rec["is_delayed"] for rec in parcel_records)
        inconsistent = len(delay_values) > 1 or (has_delayed_row and has_non_delayed_row)

        parcel = {
            "parcel_id": parcel_id,
            "project_id": project_id,
            "records": parcel_records,
            "landowner_ids": [rec["landowner_id"] for rec in parcel_records],
            "is_delayed": is_delayed,
            "delay_days": next(iter(delay_values)) if len(delay_values) == 1 and delay_values else None,
            "delay_values": delay_values,
            "reasons": reasons,
            "inconsistent": inconsistent,
        }
        parcels[parcel_id] = parcel

    return parcels


# ---------------------------------------------------------------------------
# Landowner processing
# ---------------------------------------------------------------------------

def build_landowner_groups(records: list[dict]) -> dict[str, dict]:
    """Group records by landowner_id.

    Each landowner info contains:
      - landowner_id
      - landowner_name (first non-null)
      - contact fields (first non-null per field)
      - parcels: list of parcel ids
      - owner_sequences: list of sequence numbers from records
    """
    grouped: dict[str, list[dict]] = {}
    for rec in records:
        grouped.setdefault(rec["landowner_id"], []).append(rec)

    landowners: dict[str, dict] = {}
    for landowner_id, recs in grouped.items():
        landowner_name = next((r["landowner_name"] for r in recs if r["landowner_name"]), None)
        phone = next((r["phone_number"] for r in recs if r["phone_number"]), None)
        email = next((r["email"] for r in recs if r["email"]), None)
        address = next((r["address"] for r in recs if r["address"]), None)
        parcels = []
        sequences = []
        for r in recs:
            if r["parcel_id"] not in parcels:
                parcels.append(r["parcel_id"])
            seq = r["owner_sequence_in_parcel"]
            if seq is not None and seq not in sequences:
                sequences.append(seq)

        landowners[landowner_id] = {
            "landowner_id": landowner_id,
            "landowner_name": landowner_name,
            "phone_number": phone,
            "email": email,
            "address": address,
            "parcels": parcels,
            "owner_sequences": sequences,
        }

    return landowners


# ---------------------------------------------------------------------------
# Project processing
# ---------------------------------------------------------------------------

def build_project_groups(
    records: list[dict],
    parcels: dict[str, dict],
    landowners: dict[str, dict],
) -> dict[str, dict]:
    """Group records by project_id and compute project-wise statistics."""
    # Map parcels to projects
    parcel_project: dict[str, Optional[str]] = {}
    for parcel_id, parcel in parcels.items():
        parcel_project[parcel_id] = parcel["project_id"]

    grouped: dict[str, list[dict]] = {}
    for rec in records:
        grouped.setdefault(rec["project_id"], []).append(rec)

    projects: dict[str, dict] = {}
    for project_id, project_records in grouped.items():
        # Unique parcels in this project
        project_parcel_ids: list[str] = []
        seen_parcel: set[str] = set()
        for rec in project_records:
            pid = rec["parcel_id"]
            if pid not in seen_parcel:
                seen_parcel.add(pid)
                project_parcel_ids.append(pid)

        # Count unique landowners in project
        unique_landowner_ids: set[str] = {rec["landowner_id"] for rec in project_records}

        # Parcel stats
        delayed_count = 0
        non_delayed_count = 0
        reason_distribution: dict[str, int] = {}
        for pid in project_parcel_ids:
            parcel = parcels.get(pid)
            if parcel is None:
                continue
            if parcel["is_delayed"]:
                delayed_count += 1
                for reason in parcel["reasons"]:
                    reason_distribution[reason] = reason_distribution.get(reason, 0) + 1
            else:
                non_delayed_count += 1

        total_parcels = len(project_parcel_ids)

        projects[project_id] = {
            "project_id": project_id,
            "total_records": len(project_records),
            "total_parcels": total_parcels,
            "unique_parcel_count": total_parcels,
            "unique_landowner_count": len(unique_landowner_ids),
            "delayed_parcel_count": delayed_count,
            "non_delayed_parcel_count": non_delayed_count,
            "delayed_unique_parcels": delayed_count,
            "non_delayed_unique_parcels": non_delayed_count,
            "total_owner_parcel_records": len(project_records),
            "reason_distribution": reason_distribution,
        }

    return projects


# ---------------------------------------------------------------------------
# Summary and query helpers
# ---------------------------------------------------------------------------

def build_dataset_stats(records: list[dict], parcels: dict[str, dict]) -> dict[str, Any]:
    """Build summary statistics from records and parcel groups."""
    unique_parcels = len(parcels)
    unique_landowners = len({rec["landowner_id"] for rec in records})
    total_owner_parcel_records = len(records)

    delayed_parcels = sum(1 for p in parcels.values() if p["is_delayed"])
    non_delayed_parcels = sum(1 for p in parcels.values() if not p["is_delayed"])

    # Reason distribution at parcel level
    reason_distribution: dict[str, int] = {}
    for p in parcels.values():
        if p["is_delayed"]:
            for reason in p["reasons"]:
                reason_distribution[reason] = reason_distribution.get(reason, 0) + 1

    unique_projects = len({rec["project_id"] for rec in records})

    return {
        "total_records": total_owner_parcel_records,
        "unique_projects": unique_projects,
        "unique_parcels": unique_parcels,
        "unique_landowners": unique_landowners,
        "total_owner_parcel_records": total_owner_parcel_records,
        "delayed_unique_parcels": delayed_parcels,
        "non_delayed_unique_parcels": non_delayed_parcels,
        "delay_reason_distribution": reason_distribution,
    }


def get_dataset_summary(result: dict[str, Any]) -> dict[str, Any]:
    """Return summary statistics from a cleaned dataset result."""
    if not result or result.get("status") != "success":
        return {
            "total_records": 0,
            "unique_projects": 0,
            "unique_parcels": 0,
            "unique_landowners": 0,
            "total_owner_parcel_records": 0,
            "delayed_unique_parcels": 0,
            "non_delayed_unique_parcels": 0,
            "delay_reason_distribution": {},
        }
    return result.get("stats", {})


def get_all_projects(result: dict[str, Any]) -> list[str]:
    """Return sorted list of unique project IDs."""
    if not result or result.get("status") != "success":
        return []
    return sorted(result.get("projects", {}).keys())


def get_project_summary(result: dict[str, Any], project_id: str) -> Optional[dict[str, Any]]:
    """Return project summary for a given project ID, or None."""
    if not result or result.get("status") != "success":
        return None
    projects = result.get("projects", {})
    if project_id not in projects:
        return None
    project = projects[project_id]
    # Include parcel-level details for the project
    parcels = result.get("parcels", {})
    parcel_details = []
    for pid, parcel in parcels.items():
        if parcel["project_id"] == project_id:
            parcel_details.append({
                "parcel_id": pid,
                "is_delayed": parcel["is_delayed"],
                "delay_days": parcel["delay_days"],
                "reasons": sorted(parcel["reasons"]),
                "landowner_count": len(parcel["landowner_ids"]),
            })
    project_summary = dict(project)
    project_summary["parcel_details"] = parcel_details
    return project_summary


def get_parcel_details(result: dict[str, Any], parcel_id: str) -> Optional[dict[str, Any]]:
    """Return details for a given parcel ID, including associated landowners."""
    if not result or result.get("status") != "success":
        return None
    parcels = result.get("parcels", {})
    if parcel_id not in parcels:
        return None
    parcel = parcels[parcel_id]

    # Get landowners for this parcel (from records)
    parcel_records = parcel["records"]
    landowners = []
    for rec in parcel_records:
        landowners.append({
            "landowner_id": rec["landowner_id"],
            "landowner_name": rec["landowner_name"],
            "phone_number": rec["phone_number"],
            "email": rec["email"],
            "address": rec["address"],
            "owner_sequence_in_parcel": rec["owner_sequence_in_parcel"],
        })

    # De-duplicate landowners by ID while preserving first-seen owner sequence.
    unique_landowners: list[dict] = []
    seen_landowners: set[str] = set()
    for landowner in landowners:
        if landowner["landowner_id"] not in seen_landowners:
            seen_landowners.add(landowner["landowner_id"])
            unique_landowners.append(landowner)

    return {
        "parcel_id": parcel_id,
        "project_id": parcel["project_id"],
        "is_delayed": parcel["is_delayed"],
        "delay_days": parcel["delay_days"],
        "delay_reasons": sorted(parcel["reasons"]),
        "landowners": unique_landowners,
        "landowner_count": len(unique_landowners),
    }
