import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  FastForward,
  Loader2,
  Maximize,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Rewind,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { VideoDetail, VideoSource } from '@shared/types';
import { formatDuration } from '@shared/format';
import { useI18n } from '../i18n/I18nProvider';
import MirrorImage from './MirrorImage';
import styles from './EnhancedVideoPlayer.module.scss';

interface EnhancedVideoPlayerProps {
  detail: VideoDetail;
  /** Controlled quality selection (VideoPage owns it for downloads). */
  qualityLabel: string;
  onQualityChange: (label: string) => void;
  /** Resume position in seconds (0 = start). Applied once per video. */
  resumePositionSec?: number;
  /**
   * Local offline rendition (`r34v-media://local/<id>`): played directly
   * without the proxy until the user picks a different quality.
   */
  offlineMediaUrl?: string | null;
  defaultSpeed?: number;
  defaultLoop?: boolean;
  defaultVolume?: number;
  theater: boolean;
  onToggleTheater: () => void;
  onEnded?: () => void;
  /** Persist progress (history) — throttled by the player. */
  onProgress: (positionSec: number) => void;
}

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export default function EnhancedVideoPlayer({
  detail,
  qualityLabel,
  onQualityChange,
  resumePositionSec = 0,
  offlineMediaUrl = null,
  defaultSpeed = 1,
  defaultLoop = false,
  defaultVolume = 0.8,
  theater,
  onToggleTheater,
  onEnded,
  onProgress,
}: EnhancedVideoPlayerProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const resumeDoneFor = useRef<number>(-1);
  const lastReportRef = useRef(0);

  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(defaultVolume);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(defaultSpeed);
  const [loop, setLoop] = useState(defaultLoop);
  const [abStart, setAbStart] = useState<number | null>(null);
  const [abLoop, setAbLoop] = useState<{ a: number; b: number } | null>(null);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [preferOffline, setPreferOffline] = useState(Boolean(offlineMediaUrl));

  // New video (or newly available offline copy): prefer offline again and clear A-B points.
  useEffect(() => {
    setPreferOffline(Boolean(offlineMediaUrl));
    setAbStart(null);
    setAbLoop(null);
  }, [detail.id, offlineMediaUrl]);

  const source: VideoSource | undefined =
    detail.sources.find((s) => s.label === qualityLabel) ?? detail.sources[0];
  const usingOffline = Boolean(preferOffline && offlineMediaUrl);

  // ── prepare the rendition through the stream proxy ─────────────────────
  useEffect(() => {
    if (usingOffline && offlineMediaUrl) {
      setMediaUrl(offlineMediaUrl);
      setLoading(false);
      setError(null);
      if (reloadTick > 0) videoRef.current?.load();
      return;
    }
    const desktop = window.desktop;
    if (!desktop || !source) {
      setError(t('common-bridgeUnavailable'));
      setLoading(false);
      return;
    }
    let cancelled = false;
    setMediaUrl(null);
    setLoading(true);
    setError(null);
    void desktop.player
      .prepareStream({
        videoId: detail.id,
        qualityLabel: source.label,
        streamUrl: source.streamUrl,
        pageUrl: detail.url,
      })
      .then((url) => {
        if (cancelled) return;
        setMediaUrl(url);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Re-prepare only when the rendition identity changes.
  }, [detail.id, source?.label, source?.streamUrl, reloadTick, usingOffline, offlineMediaUrl, t]);

  // ── apply playback defaults when the element binds ─────────────────────
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
    video.playbackRate = speed;
    video.loop = loop && !abLoop;
  }, [mediaUrl, volume, muted, speed, loop, abLoop]);

  const reportProgress = useCallback(
    (positionSec: number, force = false) => {
      const now = Date.now();
      if (!force && now - lastReportRef.current < 5000) return;
      lastReportRef.current = now;
      onProgress(positionSec);
    },
    [onProgress]
  );

  // Final progress flush on unmount / video change.
  useEffect(() => {
    return () => {
      const video = videoRef.current;
      if (video && video.currentTime > 0) reportProgress(video.currentTime, true);
    };
  }, [detail.id, reportProgress]);

  function togglePlay(): void {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }

  function seekTo(time: number): void {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, Math.min(time, video.duration || time));
    setCurrentTime(video.currentTime);
  }

  function frameStep(delta: number): void {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    seekTo(video.currentTime + delta * (1 / 30));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const video = videoRef.current;
    if (!video) return;
    switch (event.key) {
      case ' ':
      case 'k':
        event.preventDefault();
        togglePlay();
        break;
      case 'ArrowRight':
        event.preventDefault();
        seekTo(video.currentTime + 5);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        seekTo(video.currentTime - 5);
        break;
      case ',':
        frameStep(-1);
        break;
      case '.':
        frameStep(1);
        break;
      case 'f':
        toggleFullscreen();
        break;
      case 't':
        onToggleTheater();
        break;
      case 'm':
        setMuted((m) => !m);
        break;
      default:
        break;
    }
  }

  function toggleFullscreen(): void {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void containerRef.current?.requestFullscreen().catch(() => undefined);
    }
  }

  async function togglePip(): Promise<void> {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // PiP unsupported/denied — playback continues inline.
    }
  }

  function timelinePreviewUrl(ratio: number): string | null {
    const t = detail.timeline;
    if (!t || duration <= 0) return null;
    const time = Math.floor((ratio * duration) / t.intervalSec) * t.intervalSec;
    return t.urlTemplate.replace('{time}', String(time));
  }

  function onSeekHover(event: React.MouseEvent<HTMLDivElement>): void {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    setHoverRatio(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)));
  }

  if (!source && !usingOffline) {
    return (
      <div className={styles.error} role="alert">
        {t('player-noSources')}
      </div>
    );
  }

  const hoverPreview = hoverRatio !== null ? timelinePreviewUrl(hoverRatio) : null;

  return (
    <div
      ref={containerRef}
      className={`${styles.player} ${theater ? styles.theater : ''}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label={t('player-label', { title: detail.title })}
    >
      <video
        ref={videoRef}
        className={styles.video}
        playsInline
        src={mediaUrl ?? undefined}
        poster={detail.posterUrl || undefined}
        onClick={togglePlay}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          if (videoRef.current) reportProgress(videoRef.current.currentTime, true);
        }}
        onLoadedMetadata={() => {
          const video = videoRef.current;
          if (!video) return;
          setDuration(video.duration || detail.durationSec);
          if (resumeDoneFor.current !== detail.id && resumePositionSec > 1) {
            resumeDoneFor.current = detail.id;
            video.currentTime = Math.min(resumePositionSec, Math.max(0, (video.duration || 0) - 2));
          }
        }}
        onTimeUpdate={() => {
          const video = videoRef.current;
          if (!video) return;
          setCurrentTime(video.currentTime);
          if (video.buffered.length > 0) {
            setBufferedEnd(video.buffered.end(video.buffered.length - 1));
          }
          if (abLoop && abLoop.b > abLoop.a && video.currentTime >= abLoop.b) {
            video.currentTime = abLoop.a;
          }
          reportProgress(video.currentTime);
        }}
        onEnded={() => {
          reportProgress(duration || detail.durationSec, true);
          if (!loop && !abLoop) onEnded?.();
        }}
        onError={() => {
          setLoading(false);
          setError(t('player-failed'));
        }}
        onCanPlay={() => setLoading(false)}
      />

      {loading && mediaUrl && (
        <div className={styles.loading} role="status">
          <Loader2 size={28} className={styles.spinner} aria-hidden />
          <span>{t('player-buffering')}</span>
        </div>
      )}
      {!mediaUrl && !error && (
        <div className={styles.loading} role="status">
          <Loader2 size={28} className={styles.spinner} aria-hidden />
          <span>{t('player-preparing')}</span>
        </div>
      )}
      {error && (
        <div className={styles.errorOverlay} role="alert">
          <p>{error}</p>
          <button
            type="button"
            className={styles.retryButton}
            onClick={() => {
              setError(null);
              setLoading(true);
              setReloadTick((t) => t + 1);
            }}
          >
            {t('common-retry')}
          </button>
        </div>
      )}

      <div className={styles.controls}>
        <div
          className={styles.seekWrap}
          onMouseMove={onSeekHover}
          onMouseLeave={() => setHoverRatio(null)}
        >
          {hoverPreview && hoverRatio !== null && (
            <MirrorImage
              src={hoverPreview}
              alt=""
              className={styles.hoverPreview}
              style={{ left: `${hoverRatio * 100}%` }}
            />
          )}
          {duration > 0 && bufferedEnd > 0 && (
            <div
              className={styles.bufferedBar}
              style={{ width: `${Math.min(100, (bufferedEnd / duration) * 100)}%` }}
              aria-hidden
            />
          )}
          <input
            type="range"
            className={styles.seek}
            min={0}
            max={duration || 0}
            step={0.1}
            value={currentTime}
            aria-label={t('player-seek')}
            onChange={(e) => seekTo(Number(e.target.value))}
          />
        </div>

        <div className={styles.controlRow}>
          <button type="button" className={styles.controlButton} onClick={togglePlay} aria-label={playing ? t('player-pause') : t('player-play')}>
            {playing ? <Pause size={20} aria-hidden /> : <Play size={20} aria-hidden />}
          </button>
          <button type="button" className={styles.controlButton} onClick={() => frameStep(-1)} aria-label={t('player-previousFrame')} title={t('player-previousFrameTitle')}>
            <Rewind size={17} aria-hidden />
          </button>
          <button type="button" className={styles.controlButton} onClick={() => frameStep(1)} aria-label={t('player-nextFrame')} title={t('player-nextFrameTitle')}>
            <FastForward size={17} aria-hidden />
          </button>
          <span className={styles.timeLabel}>
            {formatDuration(currentTime)} / {formatDuration(duration || detail.durationSec)}
          </span>

          <span className={styles.spacer} />

          {detail.sources.length > 0 ? (
            <label className={styles.selectLabel}>
              <span className={styles.visuallyHidden}>{t('player-quality')}</span>
              <select
                value={source?.label ?? qualityLabel}
                onChange={(e) => {
                  setPreferOffline(false);
                  onQualityChange(e.target.value);
                }}
                aria-label={t('player-quality')}
              >
                {detail.sources.map((s) => (
                  <option key={s.label} value={s.label}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          ) : qualityLabel ? (
            <span className={styles.timeLabel}>{qualityLabel}</span>
          ) : null}

          <label className={styles.selectLabel}>
            <span className={styles.visuallyHidden}>{t('player-speed')}</span>
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              aria-label={t('player-speed')}
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className={`${styles.controlButton} ${loop || abLoop ? styles.toggleActive : ''}`}
            onClick={() => {
              if (abLoop || abStart !== null) {
                setAbLoop(null);
                setAbStart(null);
              } else {
                setLoop((v) => !v);
              }
            }}
            aria-label={abLoop ? t('player-clearAbLoop') : t('player-loop')}
            title={
              abLoop
                ? t('player-abLoopRange', { a: formatDuration(abLoop.a), b: formatDuration(abLoop.b) })
                : abStart !== null
                  ? t('player-abStartSet', { a: formatDuration(abStart) })
                  : t('player-loop')
            }
          >
            <Repeat size={17} aria-hidden />
          </button>
          <button
            type="button"
            className={`${styles.controlButton} ${abStart !== null || abLoop ? styles.toggleActive : ''}`}
            onClick={() => {
              const now = videoRef.current?.currentTime ?? 0;
              if (abLoop) {
                setAbLoop(null);
                setAbStart(now);
              } else if (abStart === null) {
                setAbStart(now);
              } else {
                const a = Math.min(abStart, now);
                const b = Math.max(abStart, now);
                if (b > a + 0.1) {
                  setAbLoop({ a, b });
                  setAbStart(null);
                } else {
                  setAbStart(now);
                }
              }
            }}
            aria-label={t('player-setAbLoop')}
            title={
              abStart !== null
                ? t('player-abStartSet', { a: formatDuration(abStart) })
                : t('player-setAbLoopTitle')
            }
          >
            {abStart !== null ? 'A→B' : 'A–B'}
          </button>
          <button
            type="button"
            className={styles.controlButton}
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? t('player-unmute') : t('player-mute')}
          >
            {muted || volume === 0 ? <VolumeX size={19} aria-hidden /> : <Volume2 size={19} aria-hidden />}
          </button>
          <input
            type="range"
            className={styles.volume}
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            aria-label={t('player-volume')}
            onChange={(e) => {
              setVolume(Number(e.target.value));
              setMuted(false);
            }}
          />
          <button type="button" className={styles.controlButton} onClick={() => void togglePip()} aria-label={t('player-pip')} title={t('player-pip')}>
            <PictureInPicture2 size={18} aria-hidden />
          </button>
          <button
            type="button"
            className={`${styles.controlButton} ${theater ? styles.toggleActive : ''}`}
            onClick={onToggleTheater}
            aria-label={t('player-theater')}
            title={t('player-theaterTitle')}
          >
            <Maximize size={17} aria-hidden />
          </button>
          <button type="button" className={styles.controlButton} onClick={toggleFullscreen} aria-label={t('player-fullscreen')} title={t('player-fullscreenTitle')}>
            <Maximize size={19} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
