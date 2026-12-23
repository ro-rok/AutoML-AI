from datetime import datetime
import numpy as np
import pandas as pd
import nbformat
from nbformat.v4 import new_notebook, new_markdown_cell, new_code_cell
from reportlab.lib.pagesizes import inch
from .pdf_report import PDFReport
from .session_data import describe_cleaning, describe_transform, format_number, load_session_data
from typing import Dict, Any


MAX_REPORT_COLUMNS = 60
MAX_CHARTS = 6

METRIC_LABELS = {
    "accuracy": "Accuracy",
    "precision": "Precision",
    "recall": "Recall",
    "f1": "F1",
    "roc_auc": "ROC-AUC",
    "rmse": "RMSE",
    "mae": "MAE",
    "r2": "R²",
}


def _add_dataset_summary(report: PDFReport, data: Dict[str, Any], numeric: pd.DataFrame):
    df = data["df"]
    flags = df.select_dtypes(include=["bool"]).columns
    report.add_section(
        "Dataset summary",
        f"Prepared table: {len(df):,} rows and {len(df.columns):,} columns\n"
        f"Numeric columns: {len(numeric.columns):,}\n"
        f"Yes or no columns: {len(flags):,}\n"
        f"Text columns: {len(df.columns) - len(numeric.columns) - len(flags):,}\n"
        f"Missing values: {int(df.isna().sum().sum()):,}",
    )
    shown = list(df.columns[:MAX_REPORT_COLUMNS])
    rows = [["Column", "Type", "Missing", "Mean", "Median", "Min", "Max"]]
    for name in shown:
        series = df[name]
        missing = f"{int(series.isna().sum()):,}"
        if name in numeric.columns:
            stats = [format_number(v) for v in (series.mean(), series.median(), series.min(), series.max())]
            rows.append([name, "Numeric", missing, *stats])
        else:
            rows.append([name, "Yes or no" if name in flags else "Text", missing, "-", "-", "-", "-"])
    report.add_table(rows, col_widths=[w * inch for w in (2.1, 0.8, 0.8, 0.9, 0.9, 0.9, 0.9)])
    if len(df.columns) > len(shown):
        report.add_note(f"The first {len(shown)} of {len(df.columns):,} columns are listed.")


def _add_charts(report: PDFReport, numeric: pd.DataFrame, target: Any):
    # Columns with only two values, such as one-hot columns, say little in a histogram
    names = [c for c in numeric.columns if c != target and numeric[c].nunique() > 2][:MAX_CHARTS]
    if names:
        report.add_section("Distributions")
        for name in names:
            values = numeric[name].replace([np.inf, -np.inf], np.nan).dropna().astype(float)
            counts, edges = np.histogram(values, bins=10)
            report.add_histogram(name, counts.tolist(), [format_number(e) for e in edges[:-1]])

    if target in numeric.columns and len(numeric.columns) > 1:
        related = numeric.drop(columns=[target]).corrwith(numeric[target]).dropna()
        related = related.loc[related.abs().sort_values(ascending=False).index].head(10)
        if len(related):
            report.add_section(f"Strongest correlations with {target}")
            report.add_table(
                [["Column", "Correlation"]] + [[c, f"{v:.2f}"] for c, v in related.items()],
                col_widths=[4 * inch, 2 * inch],
            )


def _add_results(report: PDFReport, data: Dict[str, Any]):
    results = data["results"]
    if not results:
        report.add_section("Model evaluation", "No models have been trained.")
        return

    metrics = list(dict.fromkeys(m for r in results for m in (r.get("metrics") or {})))
    rows = [["Model"] + [METRIC_LABELS.get(m, m) for m in metrics]]
    for r in results:
        scores = r.get("metrics") or {}
        rows.append([r.get("model_name", "")] + [
            f"{scores[m]:.4f}" if isinstance(scores.get(m), (int, float)) else "-" for m in metrics
        ])
    report.add_section("Model evaluation", "Scores on the rows held out for testing.")
    report.add_table(rows, col_widths=[2.2 * inch] + [5 * inch / max(len(metrics), 1)] * len(metrics))
    if "roc_auc" in metrics:
        report.add_note("ROC-AUC is worked out from yes or no predictions, so it reflects one threshold only.")
    if any(t.get("type") == "class_balancing" for t in data["transforms"]):
        report.add_note(
            "Class balancing ran before the test rows were set aside, "
            "so these scores may be better than the models would do on new data."
        )

    df, target = data["df"], data["target_column"]
    classes = sorted(df[target].dropna().unique().tolist(), key=str) if target in df.columns else []
    for r in results:
        matrix = r.get("confusion_matrix")
        if not matrix or len(matrix) > 8:
            continue
        labels = classes if len(classes) == len(matrix) else [f"class {i + 1}" for i in range(len(matrix))]
        table = [[""] + [f"Predicted {c}" for c in labels]]
        table += [[f"Actual {c}"] + [f"{n:,}" for n in row] for c, row in zip(labels, matrix)]
        report.add_section(f"Confusion matrix: {r.get('model_name', '')}")
        report.add_table(table)


def generate_pdf(session_id: str, session_data: dict, config: Dict[str, Any] = None) -> str:
    """
    Generate a multi-page PDF report with charts and summaries.
    
    Args:
        session_id: Session identifier
        session_data: Session data from MongoDB
        config: Export configuration with include_sections and branding
    
    Returns:
        Path to generated PDF file
    """
    config = config or {}
    sections = config.get("include_sections") or {}
    branding = config.get("branding") or {}
    data = load_session_data(session_id, session_data)
    df, target = data["df"], data["target_column"]
    numeric = df.select_dtypes(include=["number"])

    out_path = f"{session_id}_report.pdf"
    report = PDFReport(out_path, title=branding.get("title") or "AutomatedML AI report")

    info = [f"File: {data['filename']}", f"Target column: {target or 'not chosen'}"]
    if data["uploaded_rows"] is not None:
        info.append(f"Uploaded: {data['uploaded_rows']:,} rows and {data['uploaded_columns']:,} columns")
    info += [f"Generated: {datetime.utcnow():%Y-%m-%d %H:%M} UTC", f"Session: {session_id}"]
    report.add_section("Session", "\n".join(info))

    has_rows = not df.empty
    if not has_rows and (sections.get("datasetSummary", True) or sections.get("edaCharts", True)):
        report.add_note("The rows of this table are no longer on the server, so it is not summarised here.")
    if has_rows and sections.get("datasetSummary", True):
        _add_dataset_summary(report, data, numeric)
    if has_rows and sections.get("edaCharts", True):
        _add_charts(report, numeric, target)

    unknown = "Not known, because the server has restarted since the file was uploaded." if not data["steps_known"] else None
    if sections.get("cleaningSummary", True):
        report.add_section("Cleaning", unknown or (None if data["cleaning"] else "No cleaning was applied."))
        if data["cleaning"]:
            report.add_table(
                [["Column", "What was done"]]
                + [[op.get("column", ""), describe_cleaning(op)] for op in data["cleaning"]],
                col_widths=[3 * inch, 4 * inch],
            )
    if sections.get("transformSummary", True):
        report.add_section("Transforms", unknown or (None if data["transforms"] else "No transforms were applied."))
        if data["transforms"]:
            report.add_table(
                [["Transform", "Columns"]]
                + [[describe_transform(op), ", ".join(op.get("columns") or []) or f"{target} (target)"] for op in data["transforms"]],
                col_widths=[3 * inch, 4 * inch],
            )
    if sections.get("modelEvaluation", True):
        _add_results(report, data)

    # Only shown when a model recorded it
    if sections.get("featureImportance", True):
        for r in data["results"]:
            importance = (r.get("feature_importance") or [])[:10]
            if importance:
                report.add_section(f"Feature importance: {r.get('model_name', '')}")
                report.add_table(
                    [["Feature", "Importance"]]
                    + [[i.get("feature", ""), f"{i.get('importance', 0):.4f}"] for i in importance],
                    col_widths=[4 * inch, 2 * inch],
                )

    report.build()
    return out_path


def generate_ipynb(session_id: str, session_data: dict, config: Dict[str, Any] = None) -> str:
    """
    Generate a runnable Jupyter notebook with executable cells for each pipeline step.
    
    Args:
        session_id: Session identifier
        session_data: Session data from MongoDB
        config: Export configuration with selected_model
    
    Returns:
        Path to generated notebook file
    """
    try:
        # Extract config
        if config is None:
            config = {}
        selected_model = config.get("selected_model")
        
        # Get data from session
        data = session_data.get("data", [])
        if not data and "dataset" in session_data:
            data = session_data["dataset"].get("sample_rows", [])
        
        df = pd.DataFrame(data) if data else pd.DataFrame()

        meta = session_data.get("meta", {})
        steps = meta.get("steps", {})
        
        # Get dataset info
        dataset_info = session_data.get("dataset", {})
        file_name = dataset_info.get("file_name", meta.get('filename', 'dataset.csv'))
        target_column = dataset_info.get("target_column", meta.get('target_column', 'target'))

        nb = new_notebook()
        cells = []

        # Title
        cells.append(new_markdown_cell(
            f"# AutoML-AI Exported Pipeline\n"
            f"**Session ID:** {session_id}  \n"
            f"**Generated:** {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n---"
        ))

        # 1) Data import
        cells.append(new_markdown_cell("## 1. Data Import"))
        cells.append(new_code_cell(
            "import pandas as pd\n"
            f"# if you have the original file locally:\n"
            f"df = pd.read_csv('path/to/{file_name}')\n"
            "df.head()" 
        ))

        cells.append(new_code_cell(
            "# Set your target column name below:\n"
            f"target_col = '{target_column}'  # replace with your target column name\n"
        ))
        # 2) Cleaning
        clean_steps = steps.get("clean", {})
        if clean_steps:
            cells.append(new_markdown_cell("## 2. Data Cleaning"))
            code = ["from sklearn.impute import SimpleImputer"]
            for step in (clean_steps if isinstance(clean_steps, list) else [clean_steps]):
                for col, strat in step.items():
                    if strat in ("mean", "median"):
                        code.append(f"imp = SimpleImputer(strategy='{strat}')")
                        code.append(f"df[['{col}']] = imp.fit_transform(df[['{col}']])")
                    elif strat == "mode":
                        code.append(f"df['{col}'] = df['{col}'].fillna(df['{col}'].mode()[0])")
                    elif strat == "drop":
                        code.append(f"df = df.dropna(subset=['{col}'])")
            code.append("df.head()")
            cells.append(new_code_cell("\n".join(code)))

        # 3) EDA
        cells.append(new_markdown_cell("## 3. Exploratory Data Analysis"))
        cells.append(new_code_cell(
            "import numpy as np\n"
            "num = df.select_dtypes(include=[np.number])\n"
            "print('Correlation:')\n"
            "print(num.corr().round(2).head())\n"
            "print('\\nSkewness:')\n"
            "print(num.skew().round(2).head())"
        ))

        # 4) Transformations
        transform_steps = steps.get("transform", [])
        if transform_steps:
            cells.append(new_markdown_cell("## 4. Transformations"))
            for i, t in enumerate(transform_steps, start=1):
                lines = [f"# — step {i} —"]
                # drop
                dropped = t.get("dropped_columns", [])
                if dropped:
                    lines.append(f"df = df.drop(columns={dropped})")
                # encoding
                for method, cols in t.get("encoding", {}).items():
                    if cols:
                        if method == "label":
                            lines.append("from sklearn.preprocessing import LabelEncoder")
                            for c in cols:
                                lines.append(f"df['{c}'] = LabelEncoder().fit_transform(df['{c}'])")
                        elif method == "onehot":
                            lines.append(f"df = pd.get_dummies(df, columns={cols}, drop_first=True)")
                        elif method == "ordinal":
                            lines.append("from sklearn.preprocessing import OrdinalEncoder")
                            lines.append(f"df[{cols}] = OrdinalEncoder().fit_transform(df[{cols}])")
                        elif method == "binary":
                            lines.append(f"df[{cols}] = df[{cols}].applymap(lambda x: 1 if x=='yes' else 0)")
                # scaling
                for method, cols in t.get("scaling", {}).items():
                    if cols:
                        if method == "standard":
                            lines.append("from sklearn.preprocessing import StandardScaler")
                            lines.append("sc = StandardScaler()")
                        elif method == "minmax":
                            lines.append("from sklearn.preprocessing import MinMaxScaler")
                            lines.append("sc = MinMaxScaler()")
                        elif method == "robust":
                            lines.append("from sklearn.preprocessing import RobustScaler")
                            lines.append("sc = RobustScaler()")
                        elif method == "maxabs":
                            lines.append("from sklearn.preprocessing import MaxAbsScaler")
                            lines.append("sc = MaxAbsScaler()")
                        lines.append(f"df[{cols}] = sc.fit_transform(df[{cols}])")
                # skew fix
                for method, cols in t.get("skew_fix", {}).items():
                    if cols and method != "none":
                        if method == "log":
                            lines.append(f"df[{cols}] = np.log1p(df[{cols}])")
                        elif method == "sqrt":
                            lines.append(f"df[{cols}] = np.sqrt(df[{cols}])")
                        elif method == "boxcox":
                            lines.append("from scipy.stats import boxcox")
                            for c in cols:
                                lines.append(f"df['{c}'], _ = boxcox(df['{c}'].clip(lower=1e-5))")
                        elif method == "yeojohnson":
                            lines.append("from scipy.stats import yeojohnson")
                            for c in cols:
                                lines.append(f"df['{c}'], _ = yeojohnson(df['{c}'])")
                # balancing
                for method, _ in t.get("balancing", {}).items():
                    if method == "smote":
                        lines.extend([
                            "from imblearn.over_sampling import SMOTE",
                            "sm = SMOTE(random_state=42)",
                            "X = df.drop(columns=[target_col])",
                            "y = df[target_col]",
                            "X, y = sm.fit_resample(X, y)",
                            "df = pd.concat([X, y], axis=1)"
                        ])
                    elif method == "undersample":
                        lines.extend([
                            "from imblearn.under_sampling import RandomUnderSampler",
                            "rus = RandomUnderSampler(random_state=42)",
                            "X = df.drop(columns=[target_col])",
                            "y = df[target_col]",
                            "X, y = rus.fit_resample(X, y)",
                            "df = pd.concat([X, y], axis=1)"
                        ])
                lines.append("df.head()")
                cells.append(new_code_cell("\n".join(lines)))

        # 5) Training & evaluation
        train_steps = steps.get("train", [])
        if train_steps:
            cells.append(new_markdown_cell("## 5. Model Training & Evaluation"))
            
            # Filter to selected model if specified
            if selected_model:
                train_steps = [tr for tr in train_steps if tr.get("model") == selected_model]
            
            for i, tr in enumerate(train_steps, start=1):
                mdl = tr.get("model")
                params = tr.get("params", tr.get("params_used", {}))

                lines = [
                    f"# — run {i}: {mdl} —",
                    "from sklearn.model_selection import train_test_split",
                    "from sklearn.metrics import classification_report, confusion_matrix",
                    "",
                    "# Set your target column name below:",
                    "X = df.drop(columns=[target_col])",
                    "y = df[target_col]",
                    "X_train, X_test, y_train, y_test = train_test_split(",
                    "    X, y, test_size=0.2, random_state=42, stratify=y",
                    ")",
                    "",
                ]

                # import
                if mdl == "LogisticRegression":
                    lines.append("from sklearn.linear_model import LogisticRegression")
                elif mdl == "RandomForestClassifier":
                    lines.append("from sklearn.ensemble import RandomForestClassifier")
                elif mdl == "DecisionTreeClassifier":
                    lines.append("from sklearn.tree import DecisionTreeClassifier")
                elif mdl == "KNeighborsClassifier":
                    lines.append("from sklearn.neighbors import KNeighborsClassifier")
                elif mdl == "SVC":
                    lines.append("from sklearn.svm import SVC")
                elif mdl == "GaussianNB":
                    lines.append("from sklearn.naive_bayes import GaussianNB")
                elif mdl == "XGBClassifier":
                    lines.append("from xgboost import XGBClassifier")
                elif mdl == "LinearRegression":
                    lines.append("from sklearn.linear_model import LinearRegression")

                lines.append(f"model = {mdl}(**{params})")
                lines.append("model.fit(X_train, y_train)")
                lines.append("")
                lines.append("preds = model.predict(X_test)")
                lines.append("")
                lines.append("print('Model Evaluation:')")
                lines.append("print('Classification Report:')")
                lines.append("print(classification_report(y_test, preds))")
                lines.append("")
                lines.append("print('Confusion Matrix:')")
                lines.append("print(confusion_matrix(y_test, preds))")
                lines.append("")
                lines.append("# Visualize the confusion matrix")
                lines.append("import seaborn as sns")
                lines.append("import matplotlib.pyplot as plt")
                lines.append("cm = confusion_matrix(y_test, preds)")
                lines.append("plt.figure(figsize=(10, 7))")
                lines.append("sns.heatmap(cm, annot=True, fmt='d', cmap='Blues')")
                lines.append("plt.title('Confusion Matrix')")
                lines.append("plt.xlabel('Predicted')")
                lines.append("plt.ylabel('Actual')")
                lines.append("plt.show()")
                lines.append("")
                
                cells.append(new_code_cell("\n".join(lines)))

        # Wrap up
        nb["cells"] = cells
        notebook_path = f"{session_id}_pipeline.ipynb"
        nbformat.write(nb, notebook_path)
        return notebook_path
    except Exception as e:
        print(f"Error generating IPYNB: {e}")
        raise e
