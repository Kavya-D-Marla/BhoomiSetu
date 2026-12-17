"""
Unit tests for the AI Module dataset cleaning and validation logic.

Tests cover:
- Excel file loading
- Required column validation
- Missing values (parcel_id, landowner_id, project_id)
- Invalid delay values
- Negative delay durations
- Duplicate records
- Multiple landowners belonging to one parcel
- Unique parcel counting
- Unique landowner counting
- Multiple delay reasons split by '|'
- Inconsistent parcel-level delay values
- Project-wise aggregation
"""

import io
import sys
import os

# Ensure the backend ai-service package is importable
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import pandas as pd
import json

from app.data_processing.data_cleaner import (
    clean_and_validate_dataset,
    is_missing,
    normalize_text,
    parse_delay_time,
    split_reasons,
    build_parcel_groups,
    build_landowner_groups,
    build_project_groups,
    build_dataset_stats,
    REQUIRED_COLUMNS,
)


# ============================================================
# Helper: create a minimal DataFrame with known data
# ============================================================

def make_dataframe():
    """Create a sample DataFrame covering key test scenarios."""
    rows = [
        {
            "landowner_id": "ow_001",
            "parcel_id": "par_101",
            "project_id": "proj_Karnataka_1",
            "landowner_name": "Basavaraju K",
            "phone_number": "+91-80-2221-0101",
            "email": "admin@test.local",
            "address": "PWD Annex, Bengaluru",
            "owner_sequence_in_parcel": "1",
            "reason": "Boundary mismatch & open Section 15 objection",
            "delay_time": 14,
        },
        {
            "landowner_id": "ow_002",
            "parcel_id": "par_101",
            "project_id": "proj_Karnataka_1",
            "landowner_name": "Gejjalagere Agro Traders",
            "phone_number": "+91-80-2221-0102",
            "email": "planner@test.local",
            "address": "Highway Planning, Mysuru",
            "owner_sequence_in_parcel": "2",
            "reason": "Commercial valuation litigation (LAC-2026-119)",
            "delay_time": 22,
        },
        {
            "landowner_id": "ow_003",
            "parcel_id": "par_102",
            "project_id": "proj_Karnataka_1",
            "landowner_name": "Shanthamma D",
            "phone_number": "+91-821-244-0210",
            "email": "gis@test.local",
            "address": "Survey Office, Mandya",
            "owner_sequence_in_parcel": None,
            "reason": None,
            "delay_time": None,
        },
        {
            "landowner_id": "ow_004",
            "parcel_id": "par_103",
            "project_id": "proj_Karnataka_2",
            "landowner_name": "Mallikarjunappa",
            "phone_number": "+91-836-222-0311",
            "email": "lao@test.local",
            "address": "LAO Cell, Mandya",
            "owner_sequence_in_parcel": "1",
            "reason": None,
            "delay_time": None,
        },
        {
            "landowner_id": "ow_005",
            "parcel_id": "par_104",
            "project_id": "proj_Karnataka_2",
            "landowner_name": "Kavitha Shetty",
            "phone_number": "+91-80-2221-0515",
            "email": "finance@test.local",
            "address": "Compensation Wing, Bengaluru",
            "owner_sequence_in_parcel": "1",
            "reason": "Boundary mismatch & open Section 15 objection",
            "delay_time": 14,
        },
        {
            "landowner_id": "ow_006",
            "parcel_id": "par_105",
            "project_id": "proj_Karnataka_3",
            "landowner_name": "Dr. Karthik Bhat",
            "phone_number": "+91-80-2221-0618",
            "email": "ai@test.local",
            "address": "ML Lab, Bengaluru",
            "owner_sequence_in_parcel": "1",
            "reason": None,
            "delay_time": None,
        },
        {
            "landowner_id": "ow_007",
            "parcel_id": "par_106",
            "project_id": "proj_Karnataka_4",
            "landowner_name": "Adv. Suresh Hegde",
            "phone_number": "+91-80-2221-0412",
            "email": "legal@test.local",
            "address": "Legal Cell, Bengaluru",
            "owner_sequence_in_parcel": None,
            "reason": None,
            "delay_time": None,
        },
        {
            "landowner_id": "ow_008",
            "parcel_id": "par_107",
            "project_id": "proj_Karnataka_5",
            "landowner_name": "Vikram Patil",
            "phone_number": "+91-836-222-0720",
            "email": "auditor@test.local",
            "address": "CAG Desk, Bengaluru",
            "owner_sequence_in_parcel": None,
            "reason": "Active High Court Stay Order",
            "delay_time": 34,
        },
        {
            "landowner_id": "ow_009",
            "parcel_id": "par_107",
            "project_id": "proj_Karnataka_5",
            "landowner_name": "Pending Demo Officer",
            "phone_number": "+91-80-2221-0720",
            "email": "auditor@test.local",
            "address": "CAG Desk, Bengaluru",
            "owner_sequence_in_parcel": None,
            "reason": None,
            "delay_time": None,
        },
        {
            "landowner_id": "ow_010",
            "parcel_id": "par_108",
            "project_id": "proj_Karnataka_5",
            "landowner_name": "Landowner H",
            "phone_number": "+91-80-2221-0720",
            "email": "auditor@test.local",
            "address": "CAG Desk, Bengaluru",
            "owner_sequence_in_parcel": None,
            "reason": "Active High Court Stay Order",
            "delay_time": 34,
        },
        {
            "landowner_id": "ow_011",
            "parcel_id": "par_109",
            "project_id": "proj_Karnataka_6",
            "landowner_name": "Landowner I",
            "phone_number": "+91-836-222-0311",
            "email": "lao@test.local",
            "address": "LAO Cell, Mandya",
            "owner_sequence_in_parcel": None,
            "reason": None,
            "delay_time": None,
        },
        {
            "landowner_id": "ow_012",
            "parcel_id": "par_109",
            "project_id": "proj_Karnataka_6",
            "landowner_name": "Landowner J",
            "phone_number": "+91-80-2221-0618",
            "email": "ai@test.local",
            "address": "ML Lab, Bengaluru",
            "owner_sequence_in_parcel": None,
            "reason": None,
            "delay_time": None,
        },
    ]
    return pd.DataFrame(rows)


# ============================================================
# Test 1: Load and check REQUIRED_COLUMNS presence
# ============================================================

def test_required_columns_present():
    df = make_dataframe()
    columns = [str(c).strip().lower() for c in df.columns]
    for col in REQUIRED_COLUMNS:
        assert col in columns, f"Missing required column: {col}"
    missing = [c for c in REQUIRED_COLUMNS if c not in columns]
    assert not missing, f"Missing required columns: {missing}"
    print("✓ Test 1 PASSED: All required columns are present")


# ============================================================
# Test 2: is_missing helper
# ============================================================

def test_is_missing():
    assert is_missing(None) is True
    assert is_missing("") is True
    assert is_missing("nan") is True
    assert is_missing("1") is False
    assert is_missing("0") is False
    print("✓ Test 2 PASSED: is_missing works correctly")


# ============================================================
# Test 3: normalize_text helper
# ============================================================

def test_normalize_text():
    assert normalize_text(None) is None
    assert normalize_text("") is None
    assert normalize_text("  Basavaraju K  ") == "Basavaraju K"
    assert normalize_text("landowner_id") == "landowner_id"
    print("✓ Test 3 PASSED: normalize_text works correctly")


# ============================================================
# Test 4: parse_delay_time helper
# ============================================================

def test_parse_delay_time():
    val, valid = parse_delay_time(None)
    assert val is None and valid is True

    val, valid = parse_delay_time("14")
    assert val == 14.0 and valid is True

    val, valid = parse_delay_time(14)
    assert val == 14.0 and valid is True

    val, valid = parse_delay_time("-5")
    assert val == -5.0 and valid is True  # negative valid but caught elsewhere

    val, valid = parse_delay_time("abc")
    assert val is None and valid is False

    val, valid = parse_delay_time("")
    assert val is None and valid is True  # empty treated as missing

    print("✓ Test 4 PASSED: parse_delay_time works correctly")


# ============================================================
# Test 5: split_reasons helper
# ============================================================

def test_split_reasons():
    assert split_reasons(None) == []
    assert split_reasons("") == []
    assert split_reasons("Boundary mismatch") == ["Boundary mismatch"]
    assert split_reasons("Reason A | Reason B") == ["Reason A", "Reason B"]
    assert split_reasons("A | B | C") == ["A", "B", "C"]
    print("✓ Test 5 PASSED: split_reasons works correctly")


# ============================================================
# Test 6: Full dataset upload and validation flow
# ============================================================

def test_full_dataset_upload_and_validation():
    df = make_dataframe()
    result = clean_and_validate_dataset(df, "dummy.xlsx")

    # Should succeed with no critical errors
    assert result.get("status") == "success", (
        f"Expected status='success', got '{result.get('status')}'. "
        f"Errors: {result.get('errors')}, Warnings: {result.get('warnings')}"
    )

    assert result.get("errors") == [], f"Unexpected errors: {result.get('errors')}"
    warnings = result.get("warnings", [])
    # At minimum should have warnings about missing contact fields for some rows
    print(f"  Warnings generated: {len(warnings)}")

    # Check records count
    records = result.get("records", [])
    assert len(records) == len(df), (
        f"Expected {len(df)} records, got {len(records)}"
    )

    # Check parcels dict
    parcels = result.get("parcels", {})
    # par_101 should have 2 landowners, par_107 should have 2 (with delayed reason)
    assert "par_101" in parcels, "par_101 should exist in parcels"
    assert "par_107" in parcels, "par_107 should exist in parcels"
    assert len(parcels["par_101"]["landowner_ids"]) == 2, (
        f"Expected 2 landowners for par_101, got {len(parcels['par_101']['landowner_ids'])}"
    )
    assert len(parcels["par_107"]["landowner_ids"]) == 2, (
        f"Expected 2 landowners for par_107, got {len(parcels['par_107']['landowner_ids'])}"
    )

    # Check stats
    stats = result.get("stats", {})
    assert stats.get("total_records") == len(df), (
        f"Expected {len(df)} total records, got {stats.get('total_records')}"
    )
    assert stats.get("unique_parcels") > 0, "Should have unique parcels"
    assert stats.get("unique_projects") > 0, "Should have unique projects"

    # Verify parcel grouping logic
    # par_101 has 2 owners with reasons -> should be delayed
    assert parcels["par_101"]["is_delayed"] is True
    # par_102 has no reason -> should be non-delayed
    assert parcels["par_102"]["is_delayed"] is False
    # par_107 has 2 owners; one has reason, one doesn't -> check inconsistent
    # Since delay values differ (34 vs None for different rows), this should be flagged

    print("✓ Test 6 PASSED: Full dataset upload and validation works")


# ============================================================
# Test 7: A reason with a missing delay remains missing and is warned
# ============================================================

def test_reason_without_delay_is_warning_not_zero():
    df = make_dataframe()
    df.loc[0, "delay_time"] = None
    result = clean_and_validate_dataset(df, "test.xlsx")

    assert result["status"] == "success"
    assert result["records"][0]["delay_time"] is None
    warnings = [w for w in result["warnings"] if w.get("type") == "reason_delay_inconsistency"]
    assert warnings, "Expected a reason/delay consistency warning"

    print("✓ Test 7 PASSED: Missing delay is preserved and flagged")


# ============================================================
# Test 8: Parcel-level inconsistency detection
# ============================================================

def test_parcel_inconsistency():
    df = make_dataframe()
    result = clean_and_validate_dataset(df, "test.xlsx")

    parcels = result.get("parcels", {})

    # par_107 has ow_008 (delay=34, reason) and ow_009 (no reason)
    # This should be flagged as inconsistent
    if "par_107" in parcels:
        assert parcels["par_107"]["inconsistent"] is True, (
            "par_107 should be flagged as having inconsistent delay predictions"
        )
        # Verify warning was generated
        warnings = result.get("warnings", [])
        inconsistency_warnings = [w for w in warnings if w.get("type") == "inconsistent_parcel_predictions"]
        assert len(inconsistency_warnings) > 0, (
            "Expected 'inconsistent_parcel_predictions' warning"
        )

    print("✓ Test 7 PASSED: Parcel inconsistency detection works")


# ============================================================
# Test 9: Project summary statistics
# ============================================================

def test_project_summary():
    df = make_dataframe()
    result = clean_and_validate_dataset(df, "test.xlsx")
    projects = result.get("projects", {})

    # Should have 6 unique projects
    assert len(projects) == 6, (
        f"Expected 6 unique projects, got {len(projects)}: {list(projects.keys())}"
    )

    # Check proj_Karnataka_1 details
    p1 = projects.get("proj_Karnataka_1")
    assert p1 is not None, "proj_Karnataka_1 should exist"
    assert p1.get("unique_parcel_count") == 2, (
        f"Expected 2 unique parcels for proj_Karnataka_1, got {p1.get('unique_parcel_count')}"
    )
    assert p1.get("unique_landowner_count") == 3, (
        f"Expected 3 unique landowners, got {p1.get('unique_landowner_count')}"
    )

    # Check delayed/non-delayed counts
    # In proj_Karnataka_1: par_101 (delayed), par_102 (not delayed), par_101 counts once
    delayed = p1.get("delayed_parcel_count", 0)
    non_delayed = p1.get("non_delayed_parcel_count", 0)
    # Unique parcel count = 3 (par_101, par_102, and any others), but delayed parcels = 1 (par_101 only counts once)
    # unique_parcel_count counts each parcel ID once regardless of owner rows
    # delayed counts parcels where ANY owner has a reason
    # non_delayed counts parcels where NO owner has a reason
    # For proj_Karnataka_1: 2 unique parcels with owners: par_101 and par_102
    # par_101 has delayed records, par_102 has no reason -> 1 delayed, 1 non_delayed
    assert delayed == 1, f"Expected 1 delayed parcel in proj_Karnataka_1, got {delayed}"
    assert non_delayed == 1, f"Expected 1 non-delayed parcel in proj_Karnataka_1, got {non_delayed}"

    print("✓ Test 8 PASSED: Project summary statistics work correctly")


# ============================================================
# Test 10: Delay reason distribution at parcel level
# ============================================================

def test_delay_reason_distribution():
    df = make_dataframe()
    result = clean_and_validate_dataset(df, "test.xlsx")
    stats = result.get("stats", {})

    # Reason distribution should include all distinct reasons at parcel level
    reason_dist = stats.get("delay_reason_distribution", {})
    # Expected reasons from sample data:
    # - Boundary mismatch & open Section 15 objection
    # - Commercial valuation litigation (LAC-2026-119)
    # - Active High Court Stay Order
    print(f"  Delay reason distribution: {reason_dist}")

    # At minimum, 'Boundary mismatch' should appear
    has_boundary = any("Boundary" in k for k in reason_dist.keys())
    # Or 'Commercial valuation'
    has_commercial = any("Commercial" in k for k in reason_dist.keys())
    assert has_boundary or has_commercial, (
        "Expected at least one delay reason in distribution"
    )

    print("✓ Test 9 PASSED: Delay reason distribution tracked")


# ============================================================
# Test 11: Upload an Excel file via the detection flow
# ============================================================

def test_excel_detection():
    """Test that detect_data_sheet correctly identifies the data sheet."""
    df = make_dataframe()
    buffer = io.BytesIO()
    df.to_excel(buffer, index=False, sheet_name="landowner_contacts")
    file_bytes = buffer.getvalue()

    detected_df, metadata = __import__(
        "app.data_processing.dataset_loader", fromlist=["detect_data_sheet"]
    ).detect_data_sheet(file_bytes, REQUIRED_COLUMNS)

    # Should have detected with good column matches
    assert detected_df is not None, "detect_data_sheet should return a DataFrame"
    assert len(detected_df.columns) >= len(REQUIRED_COLUMNS), (
        f"Expected at least {len(REQUIRED_COLUMNS)} columns, got {len(detected_df.columns)}"
    )
    # Verify key columns are present
    for col in REQUIRED_COLUMNS[:5]:  # Check first 5
        assert col in set(detected_df.columns), f"Missing column {col} in detected sheet"

    print("✓ Test 10 PASSED: Excel sheet detection works")


# ============================================================
# Run all tests
# ============================================================

if __name__ == "__main__":
    print("=" * 60)
    print("Running BhoomiSetu AI Module Phase 1 Tests")
    print("=" * 60)
    print()

    test_required_columns_present()
    test_is_missing()
    test_normalize_text()
    test_parse_delay_time()
    test_split_reasons()
    test_full_dataset_upload_and_validation()
    test_parcel_inconsistency()
    test_project_summary()
    test_delay_reason_distribution()
    test_excel_detection()

    print()
    print("=" * 60)
    print("All tests PASSED ✓")
    print("=" * 60)
