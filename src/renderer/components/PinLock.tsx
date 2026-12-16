import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import styles from './PinLock.module.scss';

/**
 * PIN gate overlay. Verification happens in the main process (PBKDF2);
 * the PIN never persists in the renderer beyond the input's lifetime.
 * Rendered in place of the shell while `privacyPinEnabled` is set and
 * the session is unverified.
 */
export default function PinLock({ onUnlock }: { onUnlock: () => void }) {
  const { t } = useI18n();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await window.desktop?.settings.verifyPin(pin);
      if (ok) {
        setPin('');
        onUnlock();
      } else {
        setError(t('pin-incorrect'));
        setPin('');
      }
    } catch {
      setError(t('pin-failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.overlay} role="dialog" aria-label={t('pin-title')}>
      <form className={styles.form} onSubmit={(e) => void submit(e)}>
        <Lock size={28} aria-hidden className={styles.icon} />
        <h1>{t('pin-heading')}</h1>
        <label className={styles.field}>
          <span>{t('pin-enter')}</span>
          <input
            type="password"
            inputMode="numeric"
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            aria-invalid={error !== null}
          />
        </label>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || pin.length === 0}>
          {t('pin-unlock')}
        </button>
      </form>
    </div>
  );
}
