import { Minus, Square, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import styles from './WindowControls.module.scss';

/**
 * Renderer-drawn window controls (Windows flush-right, most Linux
 * desktops). Rendered only when the platform adapter reports `custom`
 * chrome — macOS traffic lights and KDE decorations are native and are
 * never recreated here.
 */
export default function WindowControls() {
  const { t } = useI18n();
  const win = window.desktop?.window;
  if (!win) return null;
  return (
    <div className={styles.controls} role="group" aria-label={t('window-controls')}>
      <button
        type="button"
        aria-label={t('window-minimize')}
        title={t('window-minimize')}
        onClick={() => void win.minimize()}
      >
        <Minus size={16} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={t('window-maximize')}
        title={t('window-maximize')}
        onClick={() => void win.maximize()}
      >
        <Square size={14} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={t('window-close')}
        title={t('window-close')}
        className={styles.close}
        onClick={() => void win.close()}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
