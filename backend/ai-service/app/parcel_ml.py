from functools import lru_cache
from pathlib import Path
from typing import Literal

import joblib
import pandas as pd
from fastapi import APIRouter, Body, HTTPException
from pydantic import BaseModel, PositiveFloat, PositiveInt, NonNegativeInt

router = APIRouter()
MODEL = Path(__file__).resolve().parents[3] / "ml-development/models/parcel_delay_model_bundle.joblib"


class ParcelInput(BaseModel):
    district: str
    land_area_acres: PositiveFloat
    land_type: Literal["Agricultural", "Commercial", "Industrial", "Mixed", "Residential"]
    number_of_owners: PositiveInt
    ownership_record_issue: Literal[0, 1]
    compensation_dispute: Literal[0, 1]
    alignment_or_boundary_objection: Literal[0, 1]
    pending_objections_at_prediction: NonNegativeInt
    pending_court_cases_at_prediction: NonNegativeInt
    elapsed_days_at_prediction: NonNegativeInt
    survey_status_at_prediction: Literal["Completed", "Pending"]
    compensation_status_at_prediction: Literal["Completed", "Pending"]
    planned_duration_days: PositiveInt


@lru_cache(maxsize=1)
def load_model():
    return joblib.load(MODEL)


@router.post("/api/ml/parcels")
def predict(rows: list[ParcelInput] = Body(min_length=1, max_length=10000)):
    try:
        bundle = load_model()
    except (OSError, ImportError) as exc:
        raise HTTPException(503, "Parcel model unavailable") from exc
    frame = pd.DataFrame([row.model_dump() for row in rows])[bundle["features"]]
    probabilities = bundle["classifier"].predict_proba(frame)[:, 1]
    estimates = bundle["regressor"].predict(frame)
    days = [max(0, round(float(d))) if p >= bundle["threshold"] else 0
            for p, d in zip(probabilities, estimates)]
    return {"parcel_delay_days": days, "predicted_delay_days": max(days),
            "delayed_count": sum(d > 0 for d in days)}
