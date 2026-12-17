"""Standalone training script for the BhoomiSetu parcel-level two-stage delay model."""

from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import ExtraTreesRegressor, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    classification_report,
    mean_absolute_error,
    mean_squared_error,
    r2_score,
)
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DATASET_PATH = BASE_DIR / "datasets" / "LAIS_Master_Dataset_With_Landowner_Contacts.xlsx"
DEFAULT_MODEL_OUTPUT_PATH = BASE_DIR / "models" / "parcel_delay_model_bundle.joblib"
DEFAULT_THRESHOLD = 0.50

PARCEL_FEATURES = [
    "district",
    "land_area_acres",
    "land_type",
    "number_of_owners",
    "ownership_record_issue",
    "compensation_dispute",
    "alignment_or_boundary_objection",
    "pending_objections_at_prediction",
    "pending_court_cases_at_prediction",
    "elapsed_days_at_prediction",
    "survey_status_at_prediction",
    "compensation_status_at_prediction",
    "planned_duration_days",
]


def _build_preprocessor(X: pd.DataFrame) -> ColumnTransformer:
    numeric_cols = X.select_dtypes(include=["int64", "float64"]).columns.tolist()
    categorical_cols = X.select_dtypes(include=["object", "category"]).columns.tolist()

    return ColumnTransformer([
        ("num", SimpleImputer(strategy="median"), numeric_cols),
        ("cat", Pipeline([
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("encoder", OneHotEncoder(handle_unknown="ignore")),
        ]), categorical_cols),
    ])


def train_parcel_pipeline(
    master_dataset_path: Path | str = DEFAULT_DATASET_PATH,
    model_output_path: Path | str = DEFAULT_MODEL_OUTPUT_PATH,
    threshold: float = DEFAULT_THRESHOLD,
) -> dict:
    """Train the project-grouped parcel two-stage model and save the bundle."""
    master_dataset_path = Path(master_dataset_path)
    model_output_path = Path(model_output_path)

    parcel_df = pd.read_excel(master_dataset_path, sheet_name="Parcel_Level")
    parcel_df["prediction_date"] = pd.to_datetime(parcel_df["prediction_date"], errors="coerce")
    parcel_df["actual_completion_date"] = pd.to_datetime(
        parcel_df["actual_completion_date"], errors="coerce"
    )

    completed_mask = (
        parcel_df["actual_completion_date"].notna()
        & (parcel_df["actual_completion_date"] <= parcel_df["prediction_date"])
    )
    parcel_model_df = parcel_df.loc[~completed_mask].copy()

    X = parcel_model_df[PARCEL_FEATURES]
    y_reg = parcel_model_df["actual_delay_days"]
    y_clf = (y_reg > 0).astype(int)
    groups = parcel_model_df["project_id"]

    # Match the 70/15/15 project-grouped split used in LAIS_ML_Development.ipynb
    split1 = GroupShuffleSplit(n_splits=1, test_size=0.15, random_state=42)
    train_val_idx, test_idx = next(split1.split(X, y_clf, groups=groups))

    split2 = GroupShuffleSplit(n_splits=1, test_size=0.15 / 0.85, random_state=42)
    train_rel, _val_rel = next(
        split2.split(X.iloc[train_val_idx], y_clf.iloc[train_val_idx], groups=groups.iloc[train_val_idx])
    )
    train_idx = train_val_idx[train_rel]

    X_train, X_test = X.iloc[train_idx], X.iloc[test_idx]
    y_reg_train, y_reg_test = y_reg.iloc[train_idx], y_reg.iloc[test_idx]
    y_clf_train, y_clf_test = y_clf.iloc[train_idx], y_clf.iloc[test_idx]

    preprocessor = _build_preprocessor(X_train)

    clf = Pipeline([
        ("preprocessor", clone(preprocessor)),
        ("classifier", RandomForestClassifier(
            n_estimators=300,
            max_depth=10,
            min_samples_split=5,
            min_samples_leaf=2,
            class_weight="balanced",
            random_state=42,
            n_jobs=-1,
        )),
    ])
    clf.fit(X_train, y_clf_train)

    delayed_mask = y_reg_train > 0
    reg = Pipeline([
        ("preprocessor", clone(preprocessor)),
        ("regressor", ExtraTreesRegressor(
            n_estimators=300,
            max_depth=10,
            random_state=42,
            n_jobs=-1,
        )),
    ])
    reg.fit(X_train.loc[delayed_mask], y_reg_train.loc[delayed_mask])

    test_proba = clf.predict_proba(X_test)[:, 1]
    test_is_delayed = (test_proba >= threshold).astype(int)
    test_combined = np.where(
        test_is_delayed == 1,
        np.maximum(reg.predict(X_test), 0),
        0,
    )

    print("========== PARCEL TWO-STAGE TEST EVALUATION ==========")
    print(f"Train rows: {len(X_train)} | Test rows: {len(X_test)} | Threshold: {threshold}")
    print(f"Combined MAE : {mean_absolute_error(y_reg_test, test_combined):.4f}")
    print(f"Combined RMSE: {np.sqrt(mean_squared_error(y_reg_test, test_combined)):.4f}")
    print(f"Combined R2  : {r2_score(y_reg_test, test_combined):.4f}")
    print("\nStage 1 Classification on Test:")
    print(classification_report(y_clf_test, test_is_delayed, zero_division=0))

    bundle = {
        "classifier": clf,
        "regressor": reg,
        "threshold": float(threshold),
        "features": PARCEL_FEATURES,
    }
    model_output_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, model_output_path)
    print(f"Parcel pipeline saved to {model_output_path}")
    return bundle


if __name__ == "__main__":
    train_parcel_pipeline()
