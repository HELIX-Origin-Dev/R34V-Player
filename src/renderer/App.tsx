import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Compass,
  Download,
  LayoutDashboard,
  LayoutGrid,
  Library,
  Search,
  Settings as SettingsIcon,
  Shield,
  ShieldOff,
  Tags,
} from 'lucide-react';
import { isSupportedLocale, type AdShieldStats, type AppInfo, type AppSettings, type AuthState } from '@shared/types';
import { parseVideoIdFromUrl } from '@shared/urlHelpers';
import { I18nProvider, useI18n } from './i18n/I18nProvider';
import type { MessageKey } from './i18n/index';
import { routeKey, type Route } from './app/route';
import { restoreScrollPosition, saveScrollPosition } from './app/scrollMemory';
import { useRoute } from './app/useRoute';
import BossScreen from './components/BossScreen';
import ErrorBoundary from './components/ErrorBoundary';
import PinLock from './components/PinLock';
import WindowControls from './components/WindowControls';
import CatalogPage from './pages/CatalogPage';
import DashboardPage from './pages/DashboardPage';
import DiscoverPage from './pages/DiscoverPage';
import LibraryPage from './pages/LibraryPage';
import SettingsPage from './pages/SettingsPage';
import TaxonomiesPage from './pages/TaxonomiesPage';
import VideoPage from './pages/VideoPage';
import styles from './App.module.scss';
import appIconUrl from './assets/app-icon.png';

const DOCK_ITEMS: Array<{ kind: string; labelKey: MessageKey; icon: typeof Compass; route: Route }> = [
  { kind: 'dashboard', labelKey: 'shell-nav-dashboard', icon: LayoutDashboard, route: { kind: 'dashboard' } },
  { kind: 'discover', labelKey: 'shell-nav-discover', icon: Compass, route: { kind: 'discover' } },
  {
    kind: 'catalog',
    labelKey: 'shell-nav-catalog',
    icon: LayoutGrid,
    route: { kind: 'catalog', feed: 'latest' },
  },
  { kind: 'taxonomies', labelKey: 'shell-nav-directory', icon: Tags, route: { kind: 'taxonomies' } },
  { kind: 'library', labelKey: 'shell-nav-library', icon: Library, route: { kind: 'library' } },
  { kind: 'settings', labelKey: 'shell-nav-settings', icon: SettingsIcon, route: { kind: 'settings' } },
];

function dockActiveKind(route: Route): string {
  switch (route.kind) {
    case 'video':
      return 'catalog';
    default:
      return route.kind;
  }
}

function resolveTheme(scheme: AppSettings['colorScheme'] | undefined): 'dark' | 'light' {
  if (scheme === 'light') return 'light';
  if (scheme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'dark';
}

function Shell() {
  const { t } = useI18n();
  const { route, navigate, replace, back, canBack } = useRoute();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [authState, setAuthState] = useState<AuthState | null>(null);
  const [shieldStats, setShieldStats] = useState<AdShieldStats | null>(null);
  const [activeDownloads, setActiveDownloads] = useState(0);
  const [pinVerified, setPinVerified] = useState(false);
  const [bossVisible, setBossVisible] = useState(false);
  const [searchText, setSearchText] = useState('');
  const mainRef = useRef<HTMLElement | null>(null);
  const desktop = window.desktop;

  // ── bridge state ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    void desktop.app
      .getInfo()
      .then((v) => !cancelled && setInfo(v))
      .catch(() => undefined);
    void desktop.settings
      .get()
      .then((v) => !cancelled && setSettings(v))
      .catch(() => undefined);
    void desktop.auth
      .getState()
      .then((v) => !cancelled && setAuthState(v))
      .catch(() => undefined);
    void desktop.adshield
      .getStats()
      .then((v) => !cancelled && setShieldStats(v))
      .catch(() => undefined);
    void desktop.downloads
      .list()
      .then((tasks) => !cancelled && setActiveCount(tasks))
      .catch(() => undefined);

    const offSettings = desktop.on.settingsChanged((next) => setSettings(next));
    const offAuth = desktop.on.authChanged((next) => setAuthState(next));
    const offShield = desktop.on.adshieldUpdated((next) => setShieldStats(next));
    const offDownloads = desktop.on.downloadProgress((tasks) => setActiveCount(tasks));
    const offBoss = desktop.on.bossKey(() => setBossVisible((v) => !v));
    return () => {
      cancelled = true;
      offSettings();
      offAuth();
      offShield();
      offDownloads();
      offBoss();
    };
    // Bridge identity is stable for the app lifetime — load once on mount.
  }, []);

  function setActiveCount(tasks: Array<{ status: string }>): void {
    setActiveDownloads(tasks.filter((t) => t.status === 'downloading' || t.status === 'queued').length);
  }

  // ── theme ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(settings?.colorScheme);
    };
    apply();
    if (settings?.colorScheme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.colorScheme]);

  // ── per-route scroll restoration ──────────────────────────────────────
  const key = routeKey(route);
  useEffect(() => {
    const el = mainRef.current;
    if (el) el.scrollTop = restoreScrollPosition(key);
  }, [key]);

  function onMainScroll(): void {
    const el = mainRef.current;
    if (el) saveScrollPosition(key, el.scrollTop);
  }

  // ── search (incl. pasted video URLs) ──────────────────────────────────
  function onSearch(event: FormEvent): void {
    event.preventDefault();
    const text = searchText.trim();
    if (!text) return;
    const videoId = parseVideoIdFromUrl(text);
    if (videoId !== null) {
      navigate({ kind: 'video', videoId, url: text });
    } else {
      navigate({ kind: 'catalog', feed: 'search', query: text });
    }
    setSearchText('');
  }

  // ── PIN gate ───────────────────────────────────────────────────────────
  if (settings?.privacyPinEnabled && !pinVerified) {
    return (
      <>
        <PinLock onUnlock={() => setPinVerified(true)} />
        {bossVisible && <BossScreen onDismiss={() => setBossVisible(false)} />}
      </>
    );
  }

  const blockedTotal = shieldStats
    ? shieldStats.blockedRequests + shieldStats.blockedPopups + shieldStats.blockedNavigations
    : 0;
  const activeKind = dockActiveKind(route);

  return (
    <div className={styles.shell} data-sfw={settings?.sfwBlurThumbnails ? 'true' : undefined}>
      <header className={styles.topbar}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('shell-back')}
          title={t('shell-back')}
          disabled={!canBack}
          onClick={back}
        >
          <ArrowLeft size={18} aria-hidden />
        </button>
        <button
          type="button"
          className={styles.brand}
          onClick={() => navigate({ kind: 'dashboard' })}
          aria-label={t('shell-home')}
        >
          <span className={styles.brandMark} aria-hidden>
            <img src={appIconUrl} alt="" className={styles.brandIcon} />
          </span>
          <span>{t('shell-brand')}</span>
        </button>

        <form className={styles.search} onSubmit={onSearch} role="search">
          <Search size={16} aria-hidden className={styles.searchIcon} />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={t('shell-searchPlaceholder')}
            aria-label={t('shell-searchLabel')}
          />
        </form>

        <div className={styles.pills}>
          <button
            type="button"
            className={styles.pill}
            title={
              shieldStats
                ? t('shell-adshieldTitle', {
                    state: shieldStats.enabled ? t('shell-adshieldStateOn') : t('shell-adshieldStateOff'),
                    count: blockedTotal,
                  })
                : 'AdShield'
            }
            aria-label={t('shell-adshieldLabel')}
            onClick={() => navigate({ kind: 'settings', section: 'privacy' })}
          >
            {shieldStats?.enabled === false ? (
              <ShieldOff size={14} aria-hidden />
            ) : (
              <Shield size={14} aria-hidden />
            )}
            <span>{blockedTotal}</span>
          </button>
          {activeDownloads > 0 && (
            <button
              type="button"
              className={styles.pill}
              title={t('shell-downloadsActive', { count: activeDownloads })}
              aria-label={t('shell-downloadsLabel')}
              onClick={() => navigate({ kind: 'library', tab: 'downloads' })}
            >
              <Download size={14} aria-hidden />
              <span>{activeDownloads}</span>
            </button>
          )}
          {authState?.user ? (
            <button
              type="button"
              className={styles.pill}
              title={authState.user.username}
              onClick={() => navigate({ kind: 'settings', section: 'account' })}
            >
              <span>{authState.user.username}</span>
            </button>
          ) : (
            <button
              type="button"
              className={styles.pillAccent}
              onClick={() => void desktop?.auth.openAuthWindow().catch(() => undefined)}
            >
              {t('shell-signIn')}
            </button>
          )}
        </div>

        {info?.windowControls === 'custom' && <WindowControls />}
      </header>

      <main ref={mainRef} className={styles.main} onScroll={onMainScroll}>
        {route.kind === 'dashboard' && (
          <DashboardPage
            onOpenVideo={(videoId, url) => navigate({ kind: 'video', videoId, url })}
            onOpenLibraryTab={(tab) => navigate({ kind: 'library', tab })}
            onOpenCatalog={(next) => navigate(next)}
          />
        )}
        {route.kind === 'discover' && (
          <DiscoverPage
            onOpenVideo={(video) => navigate({ kind: 'video', videoId: video.id, url: video.url })}
            onOpenCatalog={(next) => navigate(next)}
          />
        )}
        {route.kind === 'catalog' && (
          <CatalogPage
            route={route}
            onOpenVideo={(video) => navigate({ kind: 'video', videoId: video.id, url: video.url })}
            onFiltersChange={(patch) => replace({ ...route, ...patch, page: 1 })}
          />
        )}
        {route.kind === 'video' && (
          <VideoPage
            videoId={route.videoId}
            url={route.url}
            onOpenVideo={(id, videoUrl) => navigate({ kind: 'video', videoId: id, url: videoUrl })}
            onOpenCatalog={(next) => navigate(next)}
          />
        )}
        {route.kind === 'library' && (
          <LibraryPage
            tab={route.tab}
            onSelectTab={(tab) => replace({ kind: 'library', tab })}
            onOpenVideo={(videoId, url) => navigate({ kind: 'video', videoId, url })}
          />
        )}
        {route.kind === 'taxonomies' && (
          <TaxonomiesPage
            route={route}
            onSelect={(next) => replace(next)}
            onOpenCatalog={(next) => navigate(next)}
          />
        )}
        {route.kind === 'settings' && <SettingsPage section={route.section} />}
      </main>

      <nav className={styles.dock} aria-label={t('shell-primaryNav')}>
        {DOCK_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeKind === item.kind;
          return (
            <button
              key={item.kind}
              type="button"
              className={active ? styles.dockActive : styles.dockButton}
              title={t(item.labelKey)}
              aria-label={t(item.labelKey)}
              aria-current={active ? 'page' : undefined}
              onClick={() => navigate(item.route)}
            >
              <Icon size={20} aria-hidden />
            </button>
          );
        })}
      </nav>

      {bossVisible && <BossScreen onDismiss={() => setBossVisible(false)} />}
    </div>
  );
}

export default function App() {
  // Locale lives in settings; load just enough here to mount the provider
  // above the shell (the shell loads the full settings state itself).
  const [locale, setLocale] = useState<AppSettings['locale']>('en');

  useEffect(() => {
    const desktop = window.desktop;
    if (!desktop) return;
    let cancelled = false;
    void desktop.settings
      .get()
      .then((v) => !cancelled && setLocale(isSupportedLocale(v.locale) ? v.locale : 'en'))
      .catch(() => undefined);
    const off = desktop.on.settingsChanged((next) =>
      setLocale(isSupportedLocale(next.locale) ? next.locale : 'en')
    );
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  return (
    <I18nProvider locale={locale}>
      <ErrorBoundary>
        <Shell />
      </ErrorBoundary>
    </I18nProvider>
  );
}
