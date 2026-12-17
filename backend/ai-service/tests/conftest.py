"""pytest configuration for BhoomiSetu AI service tests."""

import sys
import os

# Add the ai-service root to path for imports
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import pytest


@pytest.fixture
def sample_df():
    """Provide a minimal DataFrame with all required columns."""
    import pandas as pd
    rows = [
        {
            "landowner_id": "ow_001",
            "parcel_id": "par_101",
            "project_id": "proj_1",
            "landowner_name": "Test Owner",
            "phone_number": "+91-80-111-2222",
            "email": "test@example.com",
            "address": "Test Address",
            "owner_sequence_in_parcel": "1",
            "reason": "Boundary mismatch",
            "delay_time": 10,
        },
    ]
    return pd.DataFrame(rows)


@pytest.fixture
def multi_owner_df():
    """Provide a DataFrame with multiple landowners per parcel."""
    import pandas as pd
    rows = [
        {
            "landowner_id": "ow_1",
            "parcel_id": "par_A",
            "project_id": "proj_1",
            "landowner_name": "Owner A",
            "phone_number": "+91-80-111-0001",
            "email": "a@test.com",
            "address": "Addr A",
            "owner_sequence_in_parcel": "1",
            "reason": "Boundary issue",
            "delay_time": 5,
        },
        {
            "landowner_id": "ow_2",
            "parcel_id": "par_A",
            "project_id": "proj_1",
            "landowner_name": "Owner B",
            "phone_number": "+91-80-111-0002",
            "email": "b@test.com",
            "address": "Addr B",
            "owner_sequence_in_parcel": "2",
            "reason": "Boundary issue",
            "delay_time": 5,
        },
    ]
    return pd.DataFrame(rows)


def pytest_configure(config):
    config.addinivalue_line(
        "markers", "asyncio: mark test as async"
    )
