"""Standalone inference and export helpers for delayed parcel and landowner records."""

from pathlib import Path

import joblib
import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DATASET_PATH = BASE_DIR / "datasets" / "LAIS_Master_Dataset_With_Landowner_Contacts.xlsx"
DEFAULT_MODEL_BUNDLE_PATH = BASE_DIR / "models" / "parcel_delay_model_bundle.joblib"
DEFAULT_PARCEL_OUTPUT_PREFIX = BASE_DIR / "outputs" / "delayed_parcels_predicted"
DEFAULT_LANDOWNER_OUTPUT_PREFIX = BASE_DIR / "outputs" / "delayed_landowners_predicted"

PARCEL_OUTPUT_COLUMNS = [
    "parcel_id",
    "project_id",
    "section_id",
    "district",
    "land_type",
    "land_area_acres",
    "number_of_owners",
    "reason",
    "delay_time",
]

REQUIRED_OUTPUT_COLUMNS = [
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


def build_delay_reason(row: pd.Series) -> str:
    """Derive a human-readable parcel delay reason matching the Data_Dictionary."""
    if row.get("delay_time", 0) <= 0:
        return "None"

    reasons = []
    if row.get("ownership_record_issue") == 1:
        reasons.append("Ownership record issue")
    if row.get("compensation_dispute") == 1:
        reasons.append("Compensation dispute")
    if row.get("alignment_or_boundary_objection") == 1:
        reasons.append("Alignment/boundary objection")
    if row.get("pending_objections_at_prediction", 0) > 0:
        reasons.append("Pending objections")
    if row.get("pending_court_cases_at_prediction", 0) > 0:
        reasons.append("Pending court cases")
    if row.get("survey_status_at_prediction") == "Pending":
        reasons.append("Survey pending")
    if row.get("compensation_status_at_prediction") == "Pending":
        reasons.append("Compensation pending")

    if not reasons:
        return "Specific reason not available in source attributes"

    return " | ".join(reasons)


def _write_exports(df: pd.DataFrame, output_prefix: Path | str, label: str) -> pd.DataFrame:
    """Write a DataFrame to JSON, CSV, and XLSX under the given output prefix."""
    prefix_path = Path(output_prefix)
    prefix_path.parent.mkdir(parents=True, exist_ok=True)

    df.to_json(f"{prefix_path}.json", orient="records", indent=4)
    df.to_csv(f"{prefix_path}.csv", index=False)
    df.to_excel(f"{prefix_path}.xlsx", index=False)

    print(f"Exported {len(df)} {label} records to {prefix_path}.[json|csv|xlsx]")
    return df


def predict_delayed_parcels(
    parcel_df: pd.DataFrame,
    model_bundle_path: Path | str = DEFAULT_MODEL_BUNDLE_PATH,
    threshold: float | None = None,
) -> pd.DataFrame:
    """Predict delayed parcels and attach parcel-level `delay_time` and `reason`."""
    bundle_path = Path(model_bundle_path)
    if not bundle_path.exists():
        raise FileNotFoundError(f"Model bundle not found at {bundle_path}")

    bundle = joblib.load(bundle_path)
    classifier = bundle["classifier"]
    regressor = bundle["regressor"]
    features = bundle.get("features") or bundle.get("feature_columns")
    active_threshold = bundle.get("threshold", 0.5) if threshold is None else threshold

    X = parcel_df[features].copy()
    delay_proba = classifier.predict_proba(X)[:, 1]
    raw_delay_time = regressor.predict(X)

    result = parcel_df.copy()
    predicted_days = np.maximum(0, np.round(raw_delay_time).astype(int))
    result["delay_time"] = np.where(delay_proba >= active_threshold, predicted_days, 0)

    delayed = result[result["delay_time"] > 0].copy()
    if not delayed.empty:
        delayed["reason"] = delayed.apply(build_delay_reason, axis=1)
    else:
        delayed["reason"] = pd.Series(dtype="object")

    return delayed


def export_delayed_parcels(
    delayed_parcel_df: pd.DataFrame,
    output_prefix: Path | str = DEFAULT_PARCEL_OUTPUT_PREFIX,
) -> pd.DataFrame:
    """Export one row per delayed parcel with parcel details, `reason`, and `delay_time`."""
    if delayed_parcel_df.empty:
        parcel_export_df = pd.DataFrame(columns=PARCEL_OUTPUT_COLUMNS)
    else:
        parcel_export_df = delayed_parcel_df.copy()
        if "reason" not in parcel_export_df.columns:
            parcel_export_df["reason"] = parcel_export_df.apply(build_delay_reason, axis=1)
        cols = [col for col in PARCEL_OUTPUT_COLUMNS if col in parcel_export_df.columns]
        parcel_export_df = parcel_export_df[cols].copy()

    return _write_exports(parcel_export_df, output_prefix, "delayed parcel")


def export_delayed_landowners(
    delayed_parcel_df: pd.DataFrame,
    landowner_contacts_df: pd.DataFrame,
    output_prefix: Path | str = DEFAULT_LANDOWNER_OUTPUT_PREFIX,
) -> pd.DataFrame:
    """Join delayed parcel predictions with Landowner_Contacts and export JSON, CSV, and XLSX."""
    if delayed_parcel_df.empty:
        final_df = pd.DataFrame(columns=REQUIRED_OUTPUT_COLUMNS)
    else:
        delayed_parcel_df = delayed_parcel_df.copy()
        if "reason" not in delayed_parcel_df.columns:
            delayed_parcel_df["reason"] = delayed_parcel_df.apply(build_delay_reason, axis=1)
        merged_df = pd.merge(
            landowner_contacts_df,
            delayed_parcel_df[["parcel_id", "project_id", "reason", "delay_time"]],
            on=["parcel_id", "project_id"],
            how="inner",
        )
        final_df = merged_df[REQUIRED_OUTPUT_COLUMNS].copy()

    return _write_exports(final_df, output_prefix, "delayed landowner")


if __name__ == "__main__":
    print("Loading data for inference...")
    parcel_df = pd.read_excel(DEFAULT_DATASET_PATH, sheet_name="Parcel_Level")
    landowner_df = pd.read_excel(DEFAULT_DATASET_PATH, sheet_name="Landowner_Contacts")

    parcel_df["prediction_date"] = pd.to_datetime(parcel_df["prediction_date"], errors="coerce")
    parcel_df["actual_completion_date"] = pd.to_datetime(
        parcel_df["actual_completion_date"], errors="coerce"
    )
    active_mask = parcel_df["actual_completion_date"].isna() | (
        parcel_df["actual_completion_date"] > parcel_df["prediction_date"]
    )
    parcel_model_df = parcel_df.loc[active_mask].copy()

    print(f"Running inference on {len(parcel_model_df)} active parcels...")
    delayed_parcels = predict_delayed_parcels(parcel_model_df, DEFAULT_MODEL_BUNDLE_PATH)

    print("Generating parcel-level and landowner-level delayed datasets...")
    parcel_out_df = export_delayed_parcels(delayed_parcels, DEFAULT_PARCEL_OUTPUT_PREFIX)
    landowner_out_df = export_delayed_landowners(
        delayed_parcels, landowner_df, DEFAULT_LANDOWNER_OUTPUT_PREFIX
    )

    print(
        f"Verified parcel schema: rows={len(parcel_out_df)}, cols={len(parcel_out_df.columns)}, "
        f"nulls={parcel_out_df.isnull().sum().sum()}, "
        f"all_delay_gt_0={(parcel_out_df['delay_time'] > 0).all() if not parcel_out_df.empty else True}"
    )
    print(
        f"Verified landowner schema: rows={len(landowner_out_df)}, cols={len(landowner_out_df.columns)}, "
        f"nulls={landowner_out_df.isnull().sum().sum()}, "
        f"all_delay_gt_0={(landowner_out_df['delay_time'] > 0).all() if not landowner_out_df.empty else True}"
    )
