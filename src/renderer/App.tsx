import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  Download,
  LayoutDashboard,
  LayoutGrid,
  Library,
  Settings as SettingsIcon,
  Tags,
} from 'lucide-react';
import { isSupportedLocale, type AppInfo, type AppSettings } from '@shared/types';
import { parseVideoIdFromUrl } from '@shared/urlHelpers';
import { I18nProvider, useI18n } from './i18n/I18nProvider';
import type { MessageKey } from './i18n/index';
import { routeKey, type Route } from './app/route';
import { restoreScrollPosition, saveScrollPosition } from './app/scrollMemory';
import { useIsMobile } from './app/useIsMobile';
import { useRoute } from './app/useRoute';
import BossScreen from './components/BossScreen';
import ErrorBoundary from './components/ErrorBoundary';
import PinLock from './components/PinLock';
import WindowControls from './components/WindowControls';
import CatalogPage from './pages/CatalogPage';
import DownloadsPage from './pages/DownloadsPage';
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
  { kind: 'downloads', labelKey: 'library-tabDownloads', icon: Download, route: { kind: 'downloads' } },
  { kind: 'settings', labelKey: 'shell-nav-settings', icon: SettingsIcon, route: { kind: 'settings' } },
];

const MOBILE_DOCK_ITEMS: Array<{ kind: string; labelKey: MessageKey; icon: typeof Compass; route: Route }> = [
  { kind: 'dashboard', labelKey: 'shell-nav-dashboard', icon: LayoutDashboard, route: { kind: 'dashboard' } },
  { kind: 'catalog', labelKey: 'shell-nav-catalog', icon: LayoutGrid, route: { kind: 'catalog', feed: 'latest' } },
  { kind: 'library', labelKey: 'shell-nav-library', icon: Library, route: { kind: 'library' } },
  { kind: 'downloads', labelKey: 'library-tabDownloads', icon: Download, route: { kind: 'downloads' } },
  { kind: 'settings', labelKey: 'shell-nav-settings', icon: SettingsIcon, route: { kind: 'settings' } },
];

const BROWSE_SEGMENTS: Array<{ kind: 'discover' | 'catalog' | 'taxonomies'; labelKey: MessageKey; route: Route }> = [
  { kind: 'discover', labelKey: 'shell-nav-discover', route: { kind: 'discover' } },
  { kind: 'catalog', labelKey: 'shell-nav-catalog', route: { kind: 'catalog', feed: 'latest' } },
  { kind: 'taxonomies', labelKey: 'shell-nav-directory', route: { kind: 'taxonomies' } },
];

function dockActiveKind(route: Route, mobile: boolean): string {
  switch (route.kind) {
    case 'video':
      return 'catalog';
    case 'discover':
    case 'taxonomies':
      return mobile ? 'catalog' : route.kind;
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
  const isMobile = useIsMobile();
  const { route, navigate, replace, back, canBack } = useRoute();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [offlineIds, setOfflineIds] = useState<Set<number>>(new Set());
  const [pinVerified, setPinVerified] = useState(false);
  const [bossVisible, setBossVisible] = useState(false);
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
    void desktop.library
      .get()
      .then((lib) => !cancelled && setOfflineIds(new Set(lib.offline.map((i) => i.videoId))))
      .catch(() => undefined);

    const offSettings = desktop.on.settingsChanged((next) => setSettings(next));
    const offLibrary = desktop.on.libraryChanged((lib) =>
      setOfflineIds(new Set(lib.offline.map((i) => i.videoId)))
    );
    const offBoss = desktop.on.bossKey(() => setBossVisible((v) => !v));
    return () => {
      cancelled = true;
      offSettings();
      offLibrary();
      offBoss();
    };
    // Bridge identity is stable for the app lifetime — load once on mount.
  }, []);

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

  // ── PIN gate ───────────────────────────────────────────────────────────
  if (settings?.privacyPinEnabled && !pinVerified) {
    return (
      <>
        <PinLock onUnlock={() => setPinVerified(true)} />
        {bossVisible && <BossScreen onDismiss={() => setBossVisible(false)} />}
      </>
    );
  }

  const activeKind = dockActiveKind(route, isMobile);
  const dockItems = isMobile ? MOBILE_DOCK_ITEMS : DOCK_ITEMS;
  const showBrowseSwitcher =
    isMobile && (route.kind === 'discover' || route.kind === 'catalog' || route.kind === 'taxonomies');

  function openVideo(videoId: number, url?: string): void {
    // When a downloaded copy exists and the user chose the OS default
    // media player in Settings, open the local file directly; otherwise
    // open VideoPage (which defaults to playing the downloaded copy).
    if (offlineIds.has(videoId) && settings?.offlinePlaybackMode === 'system') {
      void desktop?.downloads.openFile(videoId).catch(() => undefined);
      return;
    }
    navigate({ kind: 'video', videoId, url });
  }

  function playOffline(videoId: number, url?: string): void {
    if (settings?.offlinePlaybackMode === 'system') {
      void desktop?.downloads.openFile(videoId).catch(() => undefined);
      return;
    }
    navigate({ kind: 'video', videoId, url });
  }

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

        {/* Minimal titlebar (org standard §6): search lives on the
            Catalog page; AdShield/account live in Settings; downloads
            in Library. Only brand, back, and window controls here. */}
        {info?.windowControls === 'custom' && <WindowControls />}
      </header>

      {showBrowseSwitcher && (
        <nav className={styles.mobileSegmentBar} aria-label={t('shell-nav-catalog')}>
          {BROWSE_SEGMENTS.map((seg) => {
            const active = route.kind === seg.kind;
            return (
              <button
                key={seg.kind}
                type="button"
                className={active ? styles.mobileSegmentActive : styles.mobileSegment}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(seg.route)}
              >
                {t(seg.labelKey)}
              </button>
            );
          })}
        </nav>
      )}

      <main ref={mainRef} className={styles.main} onScroll={onMainScroll}>
        {route.kind === 'dashboard' && (
          <DashboardPage
            onOpenVideo={openVideo}
            onPlayOffline={playOffline}
            onOpenLibraryTab={(tab) => navigate({ kind: 'library', tab })}
            onOpenCatalog={(next) => navigate(next)}
            onOpenDownloads={() => navigate({ kind: 'downloads' })}
          />
        )}
        {route.kind === 'discover' && (
          <DiscoverPage
            page={route.page ?? 1}
            onPageChange={(page) => replace({ kind: 'discover', page })}
            onOpenVideo={(video) => openVideo(video.id, video.url)}
            onOpenCatalog={(next) => navigate(next)}
          />
        )}
        {route.kind === 'catalog' && (
          <CatalogPage
            route={route}
            onOpenVideo={(video) => openVideo(video.id, video.url)}
            onFiltersChange={(patch) => replace({ ...route, ...patch, page: 1 })}
            onSortChange={(sortBy) => replace({ ...route, sortBy: sortBy || undefined, page: 1 })}
            onPageChange={(page) => replace({ ...route, page })}
            onSearch={(text) => {
              const videoId = parseVideoIdFromUrl(text);
              if (videoId !== null) openVideo(videoId, text);
              else navigate({ kind: 'catalog', feed: 'search', query: text });
            }}
          />
        )}
        {route.kind === 'video' && (
          <VideoPage
            videoId={route.videoId}
            url={route.url}
            onOpenVideo={openVideo}
            onOpenCatalog={(next) => navigate(next)}
          />
        )}
        {route.kind === 'library' && (
          <LibraryPage
            tab={route.tab}
            onSelectTab={(tab) => replace({ kind: 'library', tab })}
            onOpenVideo={openVideo}
            onPlayOffline={playOffline}
          />
        )}
        {route.kind === 'downloads' && (
          <DownloadsPage onOpenVideo={openVideo} onPlayOffline={playOffline} />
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

      <nav className={`${styles.dock} ${isMobile ? styles.dockMobile : ''}`} aria-label={t('shell-primaryNav')}>
        {dockItems.map((item) => {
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
              {isMobile && <span className={styles.dockLabel}>{t(item.labelKey)}</span>}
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
