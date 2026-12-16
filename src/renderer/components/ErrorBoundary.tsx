import { Component, type ReactNode } from 'react';
import { I18nContext, type I18n } from '../i18n/I18nProvider';
import styles from './ErrorBoundary.module.scss';

/**
 * Last-resort crash surface: a renderer exception shows this panel (with
 * the error message for support) instead of a blank window.
 */
export default class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  static contextType = I18nContext;
  declare context: I18n;

  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error): void {
    console.error('[renderer] uncaught error', error);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const { t } = this.context;
    return (
      <div className={styles.panel} role="alert">
        <h1>{t('error-title')}</h1>
        <p className={styles.message}>{this.state.error.message}</p>
        <button type="button" onClick={() => window.location.reload()}>
          {t('error-reload')}
        </button>
      </div>
    );
  }
}
