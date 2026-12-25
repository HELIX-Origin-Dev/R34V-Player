import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { FolderOpen, Loader2, LogOut, RefreshCw } from 'lucide-react';
import {
  SUPPORTED_LOCALES,
  type AppInfo,
  type AppSettings,
  type AuthState,
  type HardFilterSettings,
  type LogLevel,
  type OfflinePlaybackMode,
  type SupportedLocale,
} from '@shared/types';
import { useI18n } from '../i18n/I18nProvider';
import { localeLabel } from '../i18n/index';
import type { MessageKey } from '../i18n/index';
import HardFilterPage from './HardFilterPage';
import { Panel, Row, TextField, Toggle } from './formAtoms';
import styles from './settings.module.scss';

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const LOG_LEVELS: Array<{ value: LogLevel | 'off'; labelKey: MessageKey }> = [
  { value: 'off', labelKey: 'settings-logOff' },
  { value: 'error', labelKey: 'settings-logError' },
  { value: 'warn', labelKey: 'settings-logWarn' },
  { value: 'info', labelKey: 'settings-logInfo' },
  { value: 'debug', labelKey: 'settings-logDebug' },
];

export default function SettingsPage({ section }: { section?: string }) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [authState, setAuthState] = useState<AuthState | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const desktop = window.desktop;
  const isMobileNative = info?.platform === 'android' || info?.platform === 'ios';

  useEffect(() => {
    if (!desktop) {
      setLoadError(t('settings-bridgeError'));
      return;
    }
    let cancelled = false;
    void desktop.app
      .getInfo()
      .then((v) => !cancelled && setInfo(v))
      .catch(() => undefined);
    void desktop.settings
      .get()
      .then((v) => !cancelled && setSettings(v))
      .catch(() => !cancelled && setLoadError(t('settings-loadFailed')));
    void desktop.auth
      .getState()
      .then((v) => !cancelled && setAuthState(v))
      .catch(() => undefined);
    const offSettings = desktop.on.settingsChanged((next) => setSettings(next));
    const offAuth = desktop.on.authChanged((next) => setAuthState(next));
    return () => {
      cancelled = true;
      offSettings();
      offAuth();
    };
  }, [desktop, t]);

  // Deep-link section targets (pills navigate here with a section).
  useEffect(() => {
    if (!section) return;
    document.getElementById(`settings-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [section, settings]);

  async function patch(patchValues: Partial<AppSettings>): Promise<void> {
    if (!desktop) return;
    const next = await desktop.settings.update(patchValues).catch(() => null);
    if (next) setSettings(next);
  }

  async function pickDownloadsDir(): Promise<void> {
    if (!desktop) return;
    const picked = await desktop.settings.pickDownloadDir().catch(() => null);
    if (picked) void patch({ downloadsDir: picked });
  }

  if (loadError) {
    return (
      <section className={styles.page}>
        <p className={styles.status} role="alert">
          {loadError}
        </p>
      </section>
    );
  }
  if (!settings) {
    return (
      <section className={styles.page}>
        <p className={styles.status} role="status">
          <Loader2 size={18} className={styles.spinner} aria-hidden /> {t('settings-loading')}
        </p>
      </section>
    );
  }

  // Balanced 2-column masonry for half-width cards: exhaustive partition
  // minimizes column height difference, and each column's last card stretches
  // flush to the bottom so there are zero empty gaps between cards.
  const halfCards: Array<{ id: string; weight: number; node: ReactNode }> = [
    {
      id: 'playback',
      weight: isMobileNative ? 5 : 7,
      node: (
        <Panel title={t('settings-playback')} id="settings-playback">
          <Row label={t('settings-preferredQuality')} hint={t('settings-preferredQualityHint')}>
            <TextField
              label={t('settings-preferredQuality')}
              value={settings.preferredQuality}
              placeholder="720p"
              onCommit={(v) => void patch({ preferredQuality: v })}
            />
          </Row>
          <Row label={t('settings-defaultSpeed')}>
            <select
              className={styles.select}
              value={settings.defaultSpeed}
              aria-label={t('settings-defaultSpeedLabel')}
              onChange={(e) => void patch({ defaultSpeed: Number(e.target.value) })}
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </Row>
          <Row label={t('settings-defaultVolume')}>
            <input
              type="range"
              className={styles.range}
              min={0}
              max={1}
              step={0.05}
              value={settings.defaultVolume}
              aria-label={t('settings-defaultVolume')}
              onChange={(e) => void patch({ defaultVolume: Number(e.target.value) })}
            />
          </Row>
          <Row label={t('settings-loopByDefault')}>
            <Toggle
              label={t('settings-loopByDefault')}
              checked={settings.defaultLoop}
              onChange={(v) => void patch({ defaultLoop: v })}
            />
          </Row>
          <Row label={t('settings-autoplayNext')} hint={t('settings-autoplayNextHint')}>
            <Toggle
              label={t('settings-autoplayNext')}
              checked={settings.autoplayNext}
              onChange={(v) => void patch({ autoplayNext: v })}
            />
          </Row>
          {!isMobileNative && (
            <>
              <Row label={t('settings-offlinePlayback')} hint={t('settings-offlinePlaybackHint')}>
                <select
                  className={styles.select}
                  value={settings.offlinePlaybackMode}
                  aria-label={t('settings-offlinePlayback')}
                  onChange={(e) =>
                    void patch({ offlinePlaybackMode: e.target.value as OfflinePlaybackMode })
                  }
                >
                  <option value="in-app">{t('settings-offlineInApp')}</option>
                  <option value="system">{t('settings-offlineSystem')}</option>
                </select>
              </Row>
              <Row label={t('settings-ffmpeg')} hint={t('settings-ffmpegHint')}>
                <Toggle
                  label={t('settings-ffmpeg')}
                  checked={settings.ffmpegEnabled}
                  onChange={(v) => void patch({ ffmpegEnabled: v })}
                />
              </Row>
            </>
          )}
        </Panel>
      ),
    },
    {
      id: 'privacy',
      weight: isMobileNative ? 2.5 : 6.5,
      node: (
        <Panel title={t('settings-privacy')} id="settings-privacy">
          {!isMobileNative && (
            <>
              <Row label={t('settings-adshield')} hint={t('settings-adshieldHint')}>
                <Toggle
                  label={t('settings-adshield')}
                  checked={settings.adshieldEnabled}
                  onChange={(v) => void patch({ adshieldEnabled: v })}
                />
              </Row>
              <Row label={t('settings-bossKey')} hint={t('settings-bossKeyHint')}>
                <Toggle
                  label={t('settings-bossKey')}
                  checked={settings.bossKeyEnabled}
                  onChange={(v) => void patch({ bossKeyEnabled: v })}
                />
              </Row>
            </>
          )}
          <PinPanel enabled={settings.privacyPinEnabled} />
          {!isMobileNative && (
            <>
              <Row label={t('settings-devLogging')} hint={t('settings-devLoggingHint')}>
                <LogLevelSelect
                  label={t('settings-devLoggingLabel')}
                  value={settings.devLogLevel}
                  onChange={(v) => void patch({ devLogLevel: v })}
                />
              </Row>
              <Row label={t('settings-prodLogging')} hint={t('settings-prodLoggingHint')}>
                <LogLevelSelect
                  label={t('settings-prodLoggingLabel')}
                  value={settings.prodLogLevel}
                  onChange={(v) => void patch({ prodLogLevel: v })}
                />
              </Row>
            </>
          )}
        </Panel>
      ),
    },
    {
      id: 'downloads',
      weight: isMobileNative ? 1.5 : 2.5,
      node: (
        <Panel title={t('settings-downloads')} id="settings-downloads">
          {!isMobileNative && (
            <Row label={t('settings-downloadFolder')}>
              <span className={styles.inlineControls}>
                <TextField
                  label={t('settings-downloadFolder')}
                  value={settings.downloadsDir}
                  onCommit={(v) => void patch({ downloadsDir: v })}
                />
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => void pickDownloadsDir()}
                >
                  <FolderOpen size={14} aria-hidden /> {t('settings-browse')}
                </button>
              </span>
            </Row>
          )}
          <Row label={t('settings-concurrent')} hint={t('settings-concurrentHint')}>
            <select
              className={styles.select}
              value={settings.maxConcurrentDownloads}
              aria-label={t('settings-concurrent')}
              onChange={(e) => void patch({ maxConcurrentDownloads: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 6, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Row>
        </Panel>
      ),
    },
    {
      id: 'appearance',
      weight: 1.5,
      node: (
        <Panel title={t('settings-appearance')} id="settings-appearance">
          <Row label={t('settings-language')} hint={t('settings-languageHint')}>
            <select
              className={styles.select}
              value={settings.locale}
              aria-label={t('settings-language')}
              onChange={(e) => void patch({ locale: e.target.value as SupportedLocale })}
            >
              {SUPPORTED_LOCALES.map((code) => (
                <option key={code} value={code}>
                  {localeLabel(code)}
                </option>
              ))}
            </select>
          </Row>
        </Panel>
      ),
    },
  ];

  const masonryColumns: Array<Array<{ id: string; node: ReactNode }>> = [[], []];
  {
    let bestMask = 0;
    let bestDiff = Infinity;
    const total = halfCards.reduce((sum, c) => sum + c.weight, 0);
    for (let mask = 0; mask < 1 << halfCards.length; mask++) {
      let sum = 0;
      for (let i = 0; i < halfCards.length; i++) if (mask & (1 << i)) sum += halfCards[i].weight;
      const diff = Math.abs(total - 2 * sum);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestMask = mask;
      }
    }
    halfCards.forEach((card, i) => {
      masonryColumns[bestMask & (1 << i) ? 1 : 0].push(card);
    });
  }

  return (
    <section className={styles.page}>
      <h1 className={styles.pageTitle}>{t('settings-title')}</h1>

      <div className={styles.sections}>
        {/* Account login card ALWAYS first at the top of Settings */}
        <Panel title={t('settings-account')} id="settings-account">
          <AccountPanel authState={authState} onStateChange={setAuthState} />
        </Panel>

        <div className={styles.masonry}>
          {masonryColumns.map((col, ci) => (
            <div key={ci} className={styles.masonryCol}>
              {col.map((card) => (
                <Fragment key={card.id}>{card.node}</Fragment>
              ))}
            </div>
          ))}
        </div>

        <HardFilterPage
          settings={settings}
          authState={authState}
          onChange={(next: HardFilterSettings) => void patch({ hardFilter: next })}
        />
      </div>
    </section>
  );
}

function LogLevelSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: LogLevel | null;
  onChange: (v: LogLevel | null) => void;
}) {
  const { t } = useI18n();
  return (
    <select
      className={styles.select}
      aria-label={label}
      value={value ?? 'off'}
      onChange={(e) => onChange(e.target.value === 'off' ? null : (e.target.value as LogLevel))}
    >
      {LOG_LEVELS.map((o) => (
        <option key={o.value} value={o.value}>
          {t(o.labelKey)}
        </option>
      ))}
    </select>
  );
}

function PinPanel({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [current, setCurrent] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const desktop = window.desktop;

  async function submitPin(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!desktop || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      if (pin !== confirm) {
        setMessage(t('pinPanel-mismatch'));
        return;
      }
      const ok = await desktop.settings.setPin(pin);
      setMessage(ok ? t('pinPanel-saved') : t('pinPanel-tooShort'));
      if (ok) {
        setPin('');
        setConfirm('');
      }
    } catch {
      setMessage(t('pinPanel-saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function clearPin(): Promise<void> {
    if (!desktop || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const verified = await desktop.settings.verifyPin(current);
      if (!verified) {
        setMessage(t('pinPanel-currentIncorrect'));
        return;
      }
      await desktop.settings.clearPin();
      setCurrent('');
      setMessage(t('pinPanel-removed'));
    } catch {
      setMessage(t('pinPanel-removeFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.pinPanel}>
      <span className={styles.rowLabel}>
        {t('pinPanel-label')}
        <span className={styles.rowHint}>
          {enabled ? t('pinPanel-hintSet') : t('pinPanel-hintUnset')}
        </span>
      </span>
      <form className={styles.pinForm} onSubmit={(e) => void submitPin(e)}>
        <input
          type="password"
          inputMode="numeric"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder={t('pinPanel-newPlaceholder')}
          aria-label={t('pinPanel-newLabel')}
        />
        <input
          type="password"
          inputMode="numeric"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder={t('pinPanel-confirmPlaceholder')}
          aria-label={t('pinPanel-confirmLabel')}
        />
        <button type="submit" className={styles.secondaryButton} disabled={busy || pin.length === 0}>
          {enabled ? t('pinPanel-change') : t('pinPanel-set')}
        </button>
      </form>
      {enabled && (
        <form
          className={styles.pinForm}
          onSubmit={(e) => {
            e.preventDefault();
            void clearPin();
          }}
        >
          <input
            type="password"
            inputMode="numeric"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            placeholder={t('pinPanel-currentPlaceholder')}
            aria-label={t('pinPanel-currentLabel')}
          />
          <button type="submit" className={styles.secondaryButton} disabled={busy || current.length === 0}>
            {t('pinPanel-remove')}
          </button>
        </form>
      )}
      {message && (
        <p className={styles.note} role="status">
          {message}
        </p>
      )}
    </div>
  );
}

function AccountPanel({
  authState,
  onStateChange,
}: {
  authState: AuthState | null;
  onStateChange: (s: AuthState) => void;
}) {
  const { t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const desktop = window.desktop;

  async function login(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!desktop || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const state = await desktop.auth.login(username, password);
      onStateChange(state);
      setPassword('');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function syncFilters(): Promise<void> {
    if (!desktop) return;
    setBusy(true);
    try {
      const filters = await desktop.auth.syncFilters();
      setMessage(
        filters.loggedIn
          ? t('account-filtersSynced', {
              count:
                filters.tags.length +
                filters.categories.length +
                filters.models.length +
                filters.uploaders.length,
            })
          : t('account-notSignedIn')
      );
    } catch {
      setMessage(t('account-syncFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function logout(): Promise<void> {
    if (!desktop) return;
    const state = await desktop.auth.logout().catch(() => null);
    if (state) onStateChange(state);
  }

  if (authState?.user) {
    return (
      <div className={styles.accountBody}>
        <p className={styles.accountLine}>
          {t('account-signedInAs')} <strong>{authState.user.username}</strong>
        </p>
        {authState.verificationRequired && (
          <p className={styles.note} role="alert">
            {t('account-verificationNote')}
          </p>
        )}
        <div className={styles.inlineControls}>
          <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => void syncFilters()}>
            <RefreshCw size={14} aria-hidden /> {t('account-syncFilters')}
          </button>
          <button type="button" className={styles.secondaryButton} onClick={() => void logout()}>
            <LogOut size={14} aria-hidden /> {t('account-signOut')}
          </button>
        </div>
        {message && (
          <p className={styles.note} role="status">
            {message}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={styles.accountBody}>
      <p className={styles.note}>{t('account-signInNote')}</p>
      {authState?.verificationRequired && (
        <p className={styles.note} role="alert">
          {t('account-verificationRequired')}
        </p>
      )}
      <form className={styles.loginForm} onSubmit={(e) => void login(e)}>
        <label>
          {t('account-username')}
          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label>
          {t('account-password')}
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <div className={styles.inlineControls}>
          <button type="submit" className={styles.primaryButton} disabled={busy || !username || !password}>
            {t('account-signIn')}
          </button>
        </div>
      </form>
      {message && (
        <p className={styles.note} role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
