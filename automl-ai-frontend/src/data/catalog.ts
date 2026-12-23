// The methods and models the server accepts. Keys must match automl-ai-backend/app/routes/{clean,transform,train}.py.
import { num } from './format';
import type { CleanStrategy, ColumnInfo, ColumnType, Op, TransformType } from './types';

export const STEPS = [
  { id: 'upload', label: 'Upload', about: 'Check the columns and pick the target.' },
  { id: 'eda', label: 'Explore', about: 'Read each column’s distribution and gaps.' },
  { id: 'clean', label: 'Clean', about: 'Choose what happens to missing values.' },
  { id: 'transform', label: 'Transform', about: 'Turn text into numbers and scale them.' },
  { id: 'train', label: 'Train', about: 'Train up to eight models on one split.' },
  { id: 'results', label: 'Results', about: 'Compare the models on the held-out rows.' },
  { id: 'export', label: 'Export', about: 'Download a PDF report or a notebook.' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

export const CLEAN_STRATEGIES: { key: CleanStrategy; label: string; short: string; numericOnly?: boolean }[] = [
  { key: 'fill_mean', label: 'Fill with the mean', short: 'Mean', numericOnly: true },
  { key: 'fill_median', label: 'Fill with the median', short: 'Median', numericOnly: true },
  { key: 'fill_mode', label: 'Fill with the most common value', short: 'Most common value' },
  { key: 'fill_constant', label: 'Fill with a fixed value', short: 'A value you choose' },
  { key: 'forward_fill', label: 'Copy the row above', short: 'Copy the row above' },
  { key: 'backward_fill', label: 'Copy the row below', short: 'Copy the row below' },
  { key: 'drop_rows', label: 'Drop the rows', short: 'Drop these rows' },
];
export const strategiesFor = (type: ColumnType) =>
  CLEAN_STRATEGIES.filter((s) => !s.numericOnly || type === 'numerical');
export const strategyLabel = (key: CleanStrategy) => CLEAN_STRATEGIES.find((s) => s.key === key)?.label ?? key;

/** A starting point, not a verdict: the median resists a long tail, the mean suits a balanced column. */
export const suggestStrategy = (c: ColumnInfo): CleanStrategy =>
  c.type !== 'numerical' ? 'fill_mode' : Math.abs(c.skew ?? 0) > 1 ? 'fill_median' : 'fill_mean';

export interface TransformGroup {
  type: TransformType;
  label: string;
  about: string;
  applies: 'numerical' | 'categorical' | 'target';
  methods: { key: string; label: string; suggested?: boolean }[];
}
export const TRANSFORM_GROUPS: TransformGroup[] = [
  {
    type: 'encoding',
    label: 'Encoding',
    about: 'Models need numbers. Encoding turns each text column into one or more numeric ones.',
    applies: 'categorical',
    methods: [
      { key: 'onehot', label: 'One-hot', suggested: true },
      { key: 'label', label: 'Label' },
      { key: 'ordinal', label: 'Ordinal' },
      { key: 'binary', label: 'Binary (yes = 1, anything else = 0)' },
    ],
  },
  {
    type: 'skew_correction',
    label: 'Skew correction',
    about: 'Pulls in long tails so extreme values weigh less.',
    applies: 'numerical',
    methods: [
      { key: 'log', label: 'Log (log1p)' },
      { key: 'sqrt', label: 'Square root' },
      { key: 'boxcox', label: 'Box-Cox' },
      { key: 'yeojohnson', label: 'Yeo-Johnson' },
    ],
  },
  {
    type: 'scaling',
    label: 'Scaling',
    about: 'Puts numeric columns on a similar range.',
    applies: 'numerical',
    methods: [
      { key: 'standard', label: 'Standard', suggested: true },
      { key: 'minmax', label: 'Min-max' },
      { key: 'robust', label: 'Robust' },
      { key: 'maxabs', label: 'Max-abs' },
    ],
  },
  {
    type: 'class_balancing',
    label: 'Class balancing',
    about: 'Changes how often each target value appears, by adding or removing rows.',
    applies: 'target',
    methods: [
      { key: 'smote', label: 'SMOTE' },
      { key: 'random_oversample', label: 'Random oversample' },
      { key: 'random_undersample', label: 'Random undersample' },
    ],
  },
];
export const groupOf = (type: TransformType) => TRANSFORM_GROUPS.find((g) => g.type === type)!;

export const MODELS: { key: string; name: string; note: string }[] = [
  { key: 'logistic', name: 'Logistic Regression', note: 'Simple and easy to explain' },
  { key: 'random_forest', name: 'Random Forest', note: 'Many decision trees, averaged' },
  { key: 'decision_tree', name: 'Decision Tree', note: 'One tree of yes or no rules' },
  { key: 'knn', name: 'K-Nearest Neighbors', note: 'Compares with similar rows' },
  { key: 'svm', name: 'Support Vector Machine', note: 'Slow on large tables' },
  { key: 'xgboost', name: 'XGBoost', note: 'Boosted trees' },
  { key: 'lightgbm', name: 'LightGBM', note: 'Boosted trees, fast on large tables' },
  { key: 'naive_bayes', name: 'Naive Bayes', note: 'Very fast baseline' },
];
export const modelName = (key: string) => MODELS.find((m) => m.key === key)?.name ?? key;

export const METRICS: { key: string; label: string; phrase: string; about: string }[] = [
  { key: 'accuracy', label: 'Accuracy', phrase: 'accuracy', about: 'Share of all test rows predicted correctly.' },
  { key: 'f1', label: 'F1', phrase: 'F1', about: 'Balances precision and recall for the positive class.' },
  {
    key: 'precision',
    label: 'Precision',
    phrase: 'precision',
    about: 'Of the rows predicted positive, the share that were.',
  },
  {
    key: 'recall',
    label: 'Recall',
    phrase: 'recall',
    about: 'Of the rows that were positive, the share the model found.',
  },
  {
    key: 'roc_auc',
    label: 'ROC-AUC',
    phrase: 'ROC-AUC',
    about: 'The server calculates this from yes or no predictions, so it reflects one threshold only.',
  },
];

export function describeOp(op: Op): string {
  if (op.kind === 'clean')
    return `${strategyLabel(op.strategy)} in ${op.column}${op.strategy === 'fill_constant' ? ` (${num(op.fill_value ?? null)})` : ''}`;
  const group = groupOf(op.type);
  const method = group.methods.find((m) => m.key === op.method)?.label ?? op.method;
  return op.type === 'class_balancing'
    ? `${method} on the target`
    : `${method} ${group.label.toLowerCase()} on ${op.columns.join(', ')}`;
}
