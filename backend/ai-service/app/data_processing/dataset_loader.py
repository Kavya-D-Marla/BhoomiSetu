"""
Excel Dataset Loader for BhoomiSetu AI Module

Responsible for reading and parsing uploaded Excel files (.xlsx format).
Handles multiple sheet navigation, data dictionary extraction,
and raw dataFrame return for downstream validation and processing.

Key design decisions:
- Reads the first sheet by default (main data sheet)
- Can specify sheet name or index for flexibility
- Validates that the file is a valid Excel format
- Returns a cleaned pandas DataFrame with standardized column names
- Preserves original data for audit purposes
- Handles empty and corrupted files gracefully
"""

import pandas as pd
import io
from typing import Optional, Tuple, Any
import logging

logger = logging.getLogger(__name__)


class ExcelLoaderError(Exception):
    """Custom exception for Excel loading failures."""
    pass


def load_excel_file(
    file_content: bytes,
    sheet_name: str | int = 0,
    header_row: int = 0,
) -> Tuple[pd.DataFrame, dict[str, Any]]:
    """
    Load an Excel file and return the data DataFrame plus sheet metadata.

    Args:
        file_content: Raw bytes of the uploaded .xlsx file
        sheet_name: Sheet name (str) or index (int), default to first sheet (0)
        header_row: Row number to use as column headers, default to 0

    Returns:
        Tuple of (DataFrame, sheet_metadata_dict)

    Raises:
        ExcelLoaderError: If file cannot be loaded or is invalid
    """
    try:
        # Read Excel file from bytes
        xl_file = pd.ExcelFile(io.BytesIO(file_content))

        # Get sheet names for metadata
        sheet_names = xl_file.sheet_names

        # Determine which sheet to use
        if isinstance(sheet_name, int):
            if sheet_name < 0 or sheet_name >= len(sheet_names):
                msg = f"Sheet index {sheet_name} out of range. Available sheets: {sheet_names}"
                logger.error(msg)
                raise ExcelLoaderError(msg)
            selected_sheet = sheet_names[sheet_name]
        else:
            if sheet_name not in sheet_names:
                msg = f"Sheet '{sheet_name}' not found. Available sheets: {sheet_names}"
                logger.error(msg)
                raise ExcelLoaderError(msg)
            selected_sheet = sheet_name

        # Parse the selected sheet
        df = pd.read_excel(
            xl_file,
            sheet_name=selected_sheet,
            header=header_row,
            dtype=str,  # Read as strings initially for validation
        )

        # Normalize column names to lowercase and strip whitespace
        df.columns = [str(col).strip().lower() for col in df.columns]

        # Sheet metadata for audit trail
        sheet_metadata = {
            "sheet_name": selected_sheet,
            "total_sheets": len(sheet_names),
            "all_sheet_names": sheet_names,
            "file_rows": len(df),
            "file_columns": len(df.columns),
            "header_row_used": header_row,
        }

        # If the DataFrame is empty, mark it but don't error
        if df.empty:
            logger.warning("Loaded Excel file has no data rows")
            sheet_metadata["warning"] = "Excel file contains no data rows"

        logger.info(
            f"Successfully loaded Excel sheet '{selected_sheet}' "
            f"with {len(df)} rows and {len(df.columns)} columns"
        )

        return df, sheet_metadata

    except pd.errors.EmptyExcelFileError as e:
        msg = "Excel file is empty or contains no valid worksheets"
        logger.error(msg)
        raise ExcelLoaderError(msg) from e
    except pd.errors.ParserError as e:
        msg = f"Error parsing Excel file: {str(e)}"
        logger.error(msg)
        raise ExcelLoaderError(msg) from e
    except Exception as e:
        msg = f"Unexpected error loading Excel file: {str(e)}"
        logger.error(msg)
        raise ExcelLoaderError(msg) from e


def detect_data_sheet(
    file_content: bytes,
    required_columns: Optional[list[str]] = None,
) -> Tuple[pd.DataFrame, dict[str, Any]]:
    """Locate the workbook sheet that matches the expected data schema.

    Every worksheet is inspected. A sheet containing the greatest number of
    required column names is selected, which avoids treating ``Data_Dictionary``
    or ``README`` tabs as source records. If no schema is supplied, the first
    worksheet remains the fallback for a useful validation response.
    """
    try:
        xl_file = pd.ExcelFile(io.BytesIO(file_content))
        sheet_names = xl_file.sheet_names
        normalized_required = {column.strip().lower() for column in (required_columns or [])}
        best_candidate: tuple[int, pd.DataFrame, dict[str, Any]] | None = None

        for sheet_name in sheet_names:
            df, metadata = load_excel_file(file_content, sheet_name=sheet_name, header_row=0)
            header_matches = len(normalized_required.intersection(set(df.columns)))
            if best_candidate is None or header_matches > best_candidate[0]:
                best_candidate = (header_matches, df, metadata)

        if best_candidate is None:
            raise ExcelLoaderError("Excel file contains no readable worksheets")

        _, df, metadata = best_candidate
        metadata["schema_column_matches"] = best_candidate[0]
        metadata["selection_method"] = "required_column_match"
        logger.info("Selected data sheet '%s' with %s schema-column matches", metadata["sheet_name"], best_candidate[0])
        return df, metadata

    except ExcelLoaderError:
        raise
    except Exception as e:
        msg = f"Error auto-detecting data sheet: {str(e)}"
        logger.error(msg)
        raise ExcelLoaderError(msg) from e
