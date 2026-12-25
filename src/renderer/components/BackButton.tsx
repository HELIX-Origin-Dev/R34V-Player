import { ArrowLeft } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import styles from './BackButton.module.scss';

interface BackButtonProps {
  canBack: boolean;
  onBack: () => void;
}

/**
 * Bottom-bar back button (desktop shell left slot), shown only when
 * history exists. Mobile keeps its back button in the mobile app bar.
 */
export function BackButton({ canBack, onBack }: BackButtonProps) {
  const { t } = useI18n();
  const platform =
    typeof document !== 'undefined' ? document.documentElement.dataset.platform : undefined;
  if (!canBack || platform === 'android' || platform === 'ios') return null;
  return (
    <button
      type="button"
      className={styles.backButton}
      data-testid="page-back"
      aria-label={t('shell-back')}
      title={t('shell-back')}
      onClick={onBack}
    >
      <ArrowLeft size={16} aria-hidden="true" />
    </button>
  );
}
