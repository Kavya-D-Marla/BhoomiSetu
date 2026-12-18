# LAIS Structured Master Dataset

This directory contains the verbatim structured storage copy of `LAIS_Master_Dataset_With_Landowner_Contacts.xlsx`. All sheets, rows, columns, attribute names, values, IDs, and relationships from the original workbook are preserved without modification.

> **Important Note (from source `README` sheet):** All records, outcomes, and landowner contact values in this dataset are **synthetic and research-informed** (not actual NHAI, government, or real landowner records). Verify any contact fields before any real communication, and exclude outcome/target and administrative contact columns from ML model inputs.

---

## Stored Files

| File | Description |
| :--- | :--- |
| `LAIS_Structured_Master_Dataset.xlsx` | Complete multi-sheet Excel workbook preserving all 5 original sheets |
| `LAIS_Structured_Master_Dataset_Highway_Level.csv` | UTF-8 CSV export of the `Highway_Level` sheet (2,000 data rows, 24 columns) |
| `LAIS_Structured_Master_Dataset_Parcel_Level.csv` | UTF-8 CSV export of the `Parcel_Level` sheet (20,000 data rows, 25 columns) |
| `LAIS_Structured_Master_Dataset_Data_Dictionary.csv` | UTF-8 CSV export of the `Data_Dictionary` sheet (49 attribute rows, 4 columns) |
| `LAIS_Structured_Master_Dataset_README.csv` | UTF-8 CSV export of the `README` sheet (32 note rows, 1 column) |
| `LAIS_Structured_Master_Dataset_Landowner_Contacts.csv` | UTF-8 CSV export of the `Landowner_Contacts` sheet (38,425 data rows, 8 columns) |

---

## Sheet Overview & Relationships

### 1. `Highway_Level`
- **Rows:** 2,000 project records (+ 1 header row = 2,001 rows)
- **Columns (24):**
  - **Identifiers / Reference:** `project_id`, `prediction_date`, `acquisition_start_date`
  - **Prediction-Time Input Features:** `districts_covered_count`, `primary_district`, `total_land_area_acres`, `total_parcels`, `total_landowners`, `land_type_mix`, `ownership_record_issue_count`, `compensation_dispute_count`, `alignment_objection_count`, `pending_objections_at_prediction`, `pending_court_cases_at_prediction`, `elapsed_days_at_prediction`, `survey_progress_pct_at_prediction`, `survey_completed_by_prediction`, `compensation_progress_pct_at_prediction`, `compensation_completed_by_prediction`, `planned_duration_days`
  - **Outcomes / Targets (exclude from model inputs):** `actual_total_duration_days`, `actual_completion_date`, `actual_delay_days`, `delay_status`
- **Notes:** Target distribution in source data is 560 `Delayed` (28.00%) and 1,440 `On Time` (72.00%).

### 2. `Parcel_Level`
- **Rows:** 20,000 parcel records (+ 1 header row = 20,001 rows; 10 parcels per project)
- **Columns (25):**
  - **Identifiers / Foreign Keys:** `parcel_id` (unique primary key), `project_id` (links to `Highway_Level.project_id`), `section_id`
  - **Prediction-Time Reference & Input Features:** `prediction_date`, `district`, `land_area_acres`, `land_type`, `number_of_owners`, `ownership_record_issue`, `compensation_dispute`, `alignment_or_boundary_objection`, `pending_objections_at_prediction`, `pending_court_cases_at_prediction`, `elapsed_days_at_prediction`, `survey_status_at_prediction`, `compensation_status_at_prediction`, `planned_duration_days`
  - **Outcomes / Targets (exclude from model inputs):** `actual_total_duration_days`, `actual_completion_date`, `actual_delay_days`, `delay_status`
  - **Aggregated Landowner Contacts (administrative only):** `landowner_name`, `phone_number`, `email`, `address`
- **Notes:** Target distribution in source data is 6,000 `Delayed` (30.00%) and 14,000 `On Time` (70.00%). Multi-owner parcel contact fields are concatenated with `' | '` ordered by `owner_sequence_in_parcel` (`landowner_id` tie-breaker).

### 3. `Landowner_Contacts`
- **Rows:** 38,425 individual landowner records (+ 1 header row = 38,426 rows)
- **Columns (8):** `landowner_id`, `parcel_id`, `project_id`, `landowner_name`, `phone_number`, `email`, `address`, `owner_sequence_in_parcel`
- **Relationships:** Links to `Parcel_Level` via `parcel_id` and to `Highway_Level` via `project_id`. Preserves one row per landowner.

### 4. `Data_Dictionary`
- **Rows:** 49 attribute definitions (+ 1 header row = 50 rows)
- **Columns (4):** `Dataset`, `Attribute`, `Role`, `Description`
- **Purpose:** Documents the role and description of every column in `Highway_Level` (24 attributes) and `Parcel_Level` (25 attributes).

### 5. `README`
- **Rows:** 32 documentation notes (+ 1 header row = 33 rows)
- **Columns (1):** `README / Important notes`
- **Purpose:** Contains the original dataset provenance notes, target formulas, leakage prevention rules, and landowner contact integration notes.

---

## Primary Keys & Join Relationships

```text
Highway_Level (project_id)
  └──< Parcel_Level (parcel_id, project_id)
         └──< Landowner_Contacts (landowner_id, parcel_id, project_id)
```

- `Highway_Level.project_id` -> 1-to-many -> `Parcel_Level.project_id`
- `Parcel_Level.parcel_id` -> 1-to-many -> `Landowner_Contacts.parcel_id`
- `Highway_Level.project_id` -> 1-to-many -> `Landowner_Contacts.project_id`
