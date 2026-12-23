"""One place to read everything known about a session: its table, applied steps and results."""
from typing import Any, Dict

import pandas as pd

from app.routes.upload import session_store
from app.utils.mongodb_client import get_dataset, get_training_results


def load_session_data(session_id: str, session: Dict[str, Any]) -> Dict[str, Any]:
    """
    Combine the stored session with the live table.

    The table in memory is the current one. After a server restart only the copy in
    MongoDB is left, and the list of applied steps is no longer known (`steps_known`).
    """
    live = session_store.get(session_id)
    if live is not None:
        df = live["data"]
        meta = live.get("meta", {})
    else:
        df = pd.DataFrame(get_dataset(session_id) or [])
        meta = {}

    return {
        "df": df,
        "filename": session.get("filename") or meta.get("filename") or "unknown",
        "target_column": session.get("target_column") or meta.get("target_column"),
        "uploaded_rows": session.get("row_count"),
        "uploaded_columns": session.get("column_count"),
        "steps_known": live is not None,
        "cleaning": list(meta.get("cleaning_operations") or []),
        "transforms": list(meta.get("transform_operations") or []),
        "results": get_training_results(session_id) or [],
    }


def format_number(value: Any) -> str:
    """Readable number: thousands separators for large values, four significant digits for small ones."""
    if value is None or pd.isna(value):
        return "-"
    return f"{value:,.0f}" if 1000 <= abs(value) < 1e15 else f"{value:.4g}"


CLEANING_LABELS = {
    "drop_rows": "Drop the rows with missing values",
    "fill_mean": "Fill with the mean",
    "fill_median": "Fill with the median",
    "fill_mode": "Fill with the most common value",
    "fill_constant": "Fill with a fixed value",
    "forward_fill": "Copy the row above",
    "backward_fill": "Copy the row below",
}


def describe_cleaning(operation: Dict[str, Any]) -> str:
    strategy = operation.get("strategy", "")
    text = CLEANING_LABELS.get(strategy, strategy)
    if strategy == "fill_constant":
        text += f" ({operation.get('fill_value')})"
    return text


METHOD_LABELS = {
    "onehot": "One-hot",
    "log": "Log",
    "sqrt": "Square root",
    "boxcox": "Box-Cox",
    "yeojohnson": "Yeo-Johnson",
    "minmax": "Min-max",
    "maxabs": "Max-abs",
    "smote": "SMOTE",
}


def describe_transform(operation: Dict[str, Any]) -> str:
    method = str(operation.get("method", ""))
    label = METHOD_LABELS.get(method, method.replace("_", " ").capitalize())
    return f"{label} {str(operation.get('type', '')).replace('_', ' ')}"
