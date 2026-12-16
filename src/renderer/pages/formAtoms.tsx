import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import styles from './settings.module.scss';

/**
 * Shared form atoms for Settings — panel/row layout plus blur-committed
 * numeric and comma-list fields (no update-per-keystroke churn against
 * the settings bridge).
 */

export function Panel({
  title,
  children,
  id,
  className,
}: {
  title: string;
  children: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <section id={id} className={`${styles.panel} ${className ?? ''}`}>
      <h2 className={styles.panelHeading}>{title}</h2>
      <div className={styles.panelBody}>{children}</div>
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.rowLabel}>
        {label}
        {hint && <span className={styles.rowHint}>{hint}</span>}
      </span>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}

/** Switch-style boolean toggle. */
export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={checked ? styles.toggleOn : styles.toggle}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.toggleKnob} aria-hidden="true" />
    </button>
  );
}

/** Numeric field that commits on blur/Enter. */
export function NumberField({
  value,
  min,
  max,
  step,
  onCommit,
  label,
}: {
  value: number;
  min: number;
  max?: number;
  step?: number;
  onCommit: (value: number) => void;
  label: string;
}) {
  const [draft, setDraft] = useState(String(value));
  // Keep the draft in sync when the committed value changes elsewhere.
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    setDraft(String(value));
  }

  const commit = () => {
    const parsed = Number(draft);
    let next = Number.isFinite(parsed) ? parsed : value;
    next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      className={styles.input}
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}

/** Text field that commits on blur/Enter. */
export function TextField({
  value,
  onCommit,
  label,
  placeholder,
}: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    setDraft(value);
  }

  const commit = () => {
    if (draft !== value) onCommit(draft);
  };

  return (
    <input
      className={styles.input}
      type="text"
      value={draft}
      placeholder={placeholder}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}

/** Comma-separated string list, committed on blur/Enter. */
export function CommaListField({
  values,
  onCommit,
  label,
}: {
  values: string[];
  onCommit: (values: string[]) => void;
  label: string;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(values.join(', '));
  const [seenValues, setSeenValues] = useState(values);
  if (values !== seenValues) {
    setSeenValues(values);
    setDraft(values.join(', '));
  }

  const commit = () => {
    const next = draft
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (next.join('\u0000') !== values.join('\u0000')) onCommit(next);
  };

  return (
    <input
      className={styles.input}
      type="text"
      value={draft}
      aria-label={label}
      placeholder={t('hardFilter-keywordsPlaceholder')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
      }}
    />
  );
}
