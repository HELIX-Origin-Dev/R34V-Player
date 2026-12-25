import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  ArrowLeft,
  Compass,
  Download,
  LayoutGrid,
  Library,
  Settings as SettingsIcon,
} from 'lucide-react';
import {
  isSupportedLocale,
  type AppInfo,
  type AppSettings,
  type DownloadTask,
  type LibraryState,
} from '@shared/types';
import { parseVideoIdFromUrl } from '@shared/urlHelpers';
import { I18nProvider, useI18n } from './i18n/I18nProvider';
import type { MessageKey } from './i18n/index';
import { routeKey, type Route } from './app/route';
import { restoreScrollPosition, saveScrollPosition } from './app/scrollMemory';
import { useIsMobile } from './app/useIsMobile';
import { useRoute } from './app/useRoute';
import { BackButton } from './components/BackButton';
import BossScreen from './components/BossScreen';
import ErrorBoundary from './components/ErrorBoundary';
import PinLock from './components/PinLock';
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

/**
 * Five-pane primary dock shared across desktop and mobile:
 * Dashboard · Discover · Library · Downloads · Settings.
 * Browse (Catalog) and Directory (Taxonomies) live as sub-tabs inside
 * the consolidated Discover destination.
 */
const DOCK_ITEMS: Array<{
  kind: 'dashboard' | 'discover' | 'library' | 'downloads' | 'settings';
  labelKey: MessageKey;
  icon: typeof Compass;
  route: Route;
}> = [
  { kind: 'dashboard', labelKey: 'shell-nav-dashboard', icon: LayoutGrid, route: { kind: 'dashboard' } },
  { kind: 'discover', labelKey: 'shell-nav-discover', icon: Compass, route: { kind: 'discover' } },
  { kind: 'library', labelKey: 'shell-nav-library', icon: Library, route: { kind: 'library' } },
  { kind: 'downloads', labelKey: 'library-tabDownloads', icon: Download, route: { kind: 'downloads' } },
  { kind: 'settings', labelKey: 'shell-nav-settings', icon: SettingsIcon, route: { kind: 'settings' } },
];

const DISCOVER_SUBTABS: Array<{
  kind: 'discover' | 'catalog' | 'taxonomies';
  labelKey: MessageKey;
  route: Route;
}> = [
  { kind: 'discover', labelKey: 'shell-nav-discover', route: { kind: 'discover' } },
  { kind: 'catalog', labelKey: 'shell-nav-catalog', route: { kind: 'catalog', feed: 'latest' } },
  { kind: 'taxonomies', labelKey: 'shell-nav-directory', route: { kind: 'taxonomies' } },
];

function dockActiveKind(route: Route): 'dashboard' | 'discover' | 'library' | 'downloads' | 'settings' {
  switch (route.kind) {
    case 'dashboard':
      return 'dashboard';
    case 'discover':
    case 'catalog':
    case 'taxonomies':
    case 'video':
      return 'discover';
    case 'library':
      return 'library';
    case 'downloads':
      return 'downloads';
    case 'settings':
      return 'settings';
  }
}

function Shell() {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const { route, navigate, replace, back, canBack } = useRoute();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [library, setLibrary] = useState<LibraryState | null>(null);
  const [downloads, setDownloads] = useState<DownloadTask[]>([]);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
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
      .then((lib) => !cancelled && setLibrary(lib))
      .catch(() => undefined);
    void desktop.downloads
      .list()
      .then((list) => !cancelled && setDownloads(list))
      .catch(() => undefined);
    void desktop.auth
      .getState()
      .then((auth) => !cancelled && setSignedIn(Boolean(auth?.user)))
      .catch(() => !cancelled && setSignedIn(false));

    const offSettings = desktop.on.settingsChanged((next) => setSettings(next));
    const offLibrary = desktop.on.libraryChanged((lib) => setLibrary(lib));
    const offDownloads = desktop.on.downloadProgress((list) => setDownloads(list));
    const offAuth = desktop.on.authChanged((auth) => setSignedIn(Boolean(auth?.user)));
    const offBoss = desktop.on.bossKey(() => setBossVisible((v) => !v));
    return () => {
      cancelled = true;
      offSettings();
      offLibrary();
      offDownloads();
      offAuth();
      offBoss();
    };
  }, []);

  // ── device theme (OS light/dark via native portal/DE + Tauri + media fallback) ─
  useEffect(() => {
    let cancelled = false;
    let unlistenTheme: (() => void) | null = null;
    let unlistenFocus: (() => void) | null = null;
    const apply = (resolved: 'light' | 'dark') => {
      document.documentElement.dataset.theme = resolved;
    };
    const applySystem = async () => {
      let resolved: 'light' | 'dark' | null = null;
      try {
        const sys = await invoke<{ theme?: string | null } | null>('system_colors', { light: false });
        if (sys?.theme === 'light' || sys?.theme === 'dark') resolved = sys.theme;
      } catch {
        // fall through to window theme
      }
      if (!resolved) {
        try {
          const winTheme = await getCurrentWindow().theme();
          if (winTheme === 'light' || winTheme === 'dark') resolved = winTheme;
        } catch {
          // fall through to media query
        }
      }
      if (!resolved) {
        resolved = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      }
      if (!cancelled) apply(resolved);
    };

    void applySystem();
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const onMedia = () => void applySystem();
    query.addEventListener('change', onMedia);
    void getCurrentWindow()
      .onThemeChanged(() => void applySystem())
      .then((fn) => {
        if (cancelled) fn();
        else unlistenTheme = fn;
      })
      .catch(() => undefined);
    void getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (focused) void applySystem();
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenFocus = fn;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      query.removeEventListener('change', onMedia);
      unlistenTheme?.();
      unlistenFocus?.();
    };
  }, []);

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

  const offlineIds = new Set((library?.offline ?? []).map((i) => i.videoId));
  const libraryBadge = (library?.localFavorites.length ?? 0) + (library?.offline.length ?? 0);
  const activeDownloadsCount = downloads.filter(
    (d) => d.status === 'downloading' || d.status === 'queued'
  ).length;

  const activeKind = dockActiveKind(route);
  const showDiscoverSubnav =
    route.kind === 'discover' || route.kind === 'catalog' || route.kind === 'taxonomies';
  // Native OS window frame owns title & controls on desktop; render app bar on mobile only.
  const showAppBar = info?.platform === 'android' || info?.platform === 'ios';

  function openVideo(videoId: number, url?: string): void {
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

  // Signed-out click redirect: any click outside Settings bounces straight
  // to the Account login card at the top of Settings. Once signed in, all
  // clicks work normally and this never fires.
  const handleSignedOutClickCapture = (event: React.MouseEvent) => {
    if (signedIn !== false || route.kind === 'settings') return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-testid="dock-settings"]')) return;
    event.preventDefault();
    event.stopPropagation();
    navigate({ kind: 'settings', section: 'account' });
  };

  return (
    <div
      className={styles.shell}
      data-signed-out={signedIn === false ? 'true' : undefined}
      onClickCapture={handleSignedOutClickCapture}
    >
      {showAppBar ? (
        <header className={styles.topbar}>
          <div className={styles.topLeft}>
            <button
              type="button"
              className={styles.brand}
              onClick={() => navigate({ kind: 'dashboard' })}
              aria-label={t('shell-home')}
            >
              <img src={appIconUrl} alt="" className={styles.brandMark} aria-hidden="true" />
              <span className={styles.brandName}>{info?.name ?? t('shell-brand')}</span>
            </button>
            <button
              type="button"
              className={styles.chromeButton}
              aria-label={t('shell-back')}
              title={t('shell-back')}
              disabled={!canBack}
              onClick={back}
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          </div>
        </header>
      ) : null}

      {showDiscoverSubnav ? (
        <div className={styles.discoverSubnav} role="tablist" aria-label={t('shell-nav-discover')}>
          {DISCOVER_SUBTABS.map((seg) => {
            const active = route.kind === seg.kind;
            return (
              <button
                key={seg.kind}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.subnavBtn} ${active ? styles.subnavBtnActive : ''}`}
                onClick={() => navigate(seg.route)}
              >
                {t(seg.labelKey)}
              </button>
            );
          })}
        </div>
      ) : null}

      <main ref={mainRef} className={styles.content} onScroll={onMainScroll}>
        {route.kind === 'dashboard' && (
          <DashboardPage
            onOpenVideo={openVideo}
            onPlayOffline={playOffline}
            onOpenLibraryTab={(tab) => navigate({ kind: 'library', tab })}
            onOpenDiscover={() => navigate({ kind: 'discover' })}
            onOpenCatalog={(next) => navigate(next)}
            onOpenDownloads={() => navigate({ kind: 'downloads' })}
            onOpenSettings={() => navigate({ kind: 'settings' })}
          />
        )}
        {route.kind === 'discover' && (
          <DiscoverPage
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

      {/* Bottom bar: back button left · 5-pane dock centered · pagination slot right */}
      <div className={styles.footerBar}>
        {!isMobile ? (
          <div className={styles.dockBack}>
            <BackButton canBack={canBack} onBack={back} />
          </div>
        ) : null}
        <nav
          className={isMobile ? `${styles.dock} ${styles.mobileDock}` : styles.dock}
          aria-label={t('shell-primaryNav')}
        >
          {DOCK_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeKind === item.kind;
            const badge =
              item.kind === 'library'
                ? libraryBadge > 0
                  ? libraryBadge
                  : undefined
                : item.kind === 'downloads'
                  ? activeDownloadsCount > 0
                    ? activeDownloadsCount
                    : undefined
                  : undefined;
            return (
              <button
                key={item.kind}
                type="button"
                data-testid={`dock-${item.kind}`}
                className={`${isMobile ? styles.mobileDockItem : styles.dockItem} ${active ? styles.dockItemActive : ''}`}
                title={t(item.labelKey)}
                aria-label={t(item.labelKey)}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(item.route)}
              >
                <span className={styles.dockIcon} aria-hidden="true">
                  <Icon size={20} />
                </span>
                {isMobile ? <span className={styles.mobileDockLabel}>{t(item.labelKey)}</span> : null}
                {badge ? <span className={styles.dockBadge}>{badge}</span> : null}
              </button>
            );
          })}
        </nav>
        <div id="pagination-slot" className={styles.paginationSlot} />
      </div>

      {bossVisible && <BossScreen onDismiss={() => setBossVisible(false)} />}
    </div>
  );
}

export default function App() {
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
