import type { TagChipState } from '@shared/types';
import { useI18n } from '../i18n/I18nProvider';
import styles from './TagChip.module.scss';

interface TagChipProps {
  label: string;
  state: TagChipState;
  onCycle: () => void;
  disabled?: boolean;
}

/**
 * Click-to-cycle taxonomy chip (org standard interaction):
 * off → filter (required) → block (hidden) → off. Colour shows state;
 * blocked chips are never selectable as required filters.
 */
export default function TagChip({ label, state, onCycle, disabled }: TagChipProps) {
  const { t } = useI18n();
  const stateLabel =
    state === 'off' ? '' : state === 'filter' ? t('chip-requiredSuffix') : t('chip-blockedSuffix');
  return (
    <button
      type="button"
      className={`${styles.chip} ${styles[state]}`}
      onClick={onCycle}
      disabled={disabled}
      aria-pressed={state !== 'off'}
      title={t('chip-changeHint', { label, suffix: stateLabel })}
    >
      {label}
      {stateLabel && (
        <span className={styles.stateTag}>
          {state === 'filter' ? t('chip-requiredTag') : t('chip-blockedTag')}
        </span>
      )}
    </button>
  );
}
