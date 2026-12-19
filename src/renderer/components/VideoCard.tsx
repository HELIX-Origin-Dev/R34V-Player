import { useState } from 'react';
import { Eye, Star } from 'lucide-react';
import type { VideoSummary } from '@shared/types';
import { formatDuration } from '@shared/format';
import { useI18n } from '../i18n/I18nProvider';
import MirrorImage from './MirrorImage';
import styles from './VideoCard.module.scss';

interface VideoCardProps {
  video: VideoSummary;
  onOpen: (video: VideoSummary) => void;
}

/**
 * Catalog grid card: thumbnail (mirror-fallback), duration + HD badges,
 * watched marker, rating/views meta, and a hover preview clip when the
 * summary carries one. Title clamps to two lines so grids stay even.
 */
export default function VideoCard({ video, onOpen }: VideoCardProps) {
  const { t } = useI18n();
  const [previewing, setPreviewing] = useState(false);
  const duration = video.durationText || formatDuration(video.durationSec);

  return (
    <button
      type="button"
      className={styles.card}
      onClick={() => onOpen(video)}
      onMouseEnter={() => {
        if (video.previewMp4Url) setPreviewing(true);
      }}
      onMouseLeave={() => setPreviewing(false)}
      aria-label={video.title}
    >
      <span className={styles.thumbWrap}>
        <MirrorImage
          src={video.thumbUrl}
          fallbackSrc={video.thumbFallbackUrl}
          alt={video.title}
          className={styles.thumb}
        />
        {previewing && video.previewMp4Url && (
          <video
            className={styles.preview}
            src={video.previewMp4Url}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden
          />
        )}
        {video.isHd && <span className={styles.hdBadge}>HD</span>}
        {video.watched && (
          <span className={styles.watchedBadge} title={t('card-watched')} aria-label={t('card-watched')}>
            <Eye size={13} aria-hidden />
          </span>
        )}
        <span className={styles.durationBadge}>{duration}</span>
      </span>
      <span className={styles.body}>
        <span className={styles.title}>{video.title}</span>
        <span className={styles.meta}>
          <span className={styles.rating}>
            <Star size={12} aria-hidden fill="currentColor" /> {video.ratingPct}%
            {video.votesCount > 0 ? ` (${video.votesCount})` : ''}
          </span>
          {video.viewsText && <span>{video.viewsText}</span>}
          {video.addedText && <span>{video.addedText}</span>}
        </span>
      </span>
    </button>
  );
}
