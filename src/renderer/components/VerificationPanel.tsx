import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import styles from './VerificationPanel.module.scss';

/**
 * Shown when the site answers with a verification challenge instead of
 * content. Offers a clean retry without launching external browser windows.
 */
export default function VerificationPanel({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();

  return (
    <section className={styles.panel} role="alert">
      <ShieldAlert size={32} aria-hidden className={styles.icon} />
      <h2>{t('verification-title')}</h2>
      <p>{t('verification-body')}</p>
      <button type="button" className={styles.button} onClick={onRetry}>
        {t('common-retry')}
      </button>
    </section>
  );
}
