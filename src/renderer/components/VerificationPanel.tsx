import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import styles from './VerificationPanel.module.scss';

/**
 * Shown when the site answers with a browser-verification challenge
 * instead of content. Opens the embedded SafeBrowser window; on return
 * the caller reloads its feed.
 */
export default function VerificationPanel({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();

  async function verify(): Promise<void> {
    try {
      await window.desktop?.auth.openAuthWindow();
    } catch {
      // The window path reports through auth state; retry reloads either way.
    }
    onRetry();
  }

  return (
    <section className={styles.panel} role="alert">
      <ShieldAlert size={32} aria-hidden className={styles.icon} />
      <h2>{t('verification-title')}</h2>
      <p>{t('verification-body')}</p>
      <button type="button" className={styles.button} onClick={() => void verify()}>
        {t('verification-action')}
      </button>
    </section>
  );
}
