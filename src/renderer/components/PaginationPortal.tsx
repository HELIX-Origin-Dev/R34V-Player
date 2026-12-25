import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import styles from './PaginationPortal.module.scss';

interface PaginationPortalProps {
  page: number;
  hasPrev: boolean;
  hasNext: boolean;
  totalPages?: number;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (nextPage: number) => void;
}

/**
 * Portals compact Prev / Page / Next pagination controls into the
 * shell footer's right slot (`#pagination-slot`), matching the
 * single-row bottom-bar standard (back left · 5-pane dock centered ·
 * pagination right).
 */
export function PaginationPortal({
  page,
  hasPrev,
  hasNext,
  totalPages,
  disabled = false,
  ariaLabel,
  onChange,
}: PaginationPortalProps) {
  const { t } = useI18n();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setSlot(document.getElementById('pagination-slot'));
  }, []);

  if (!slot || (!hasPrev && !hasNext)) return null;

  const indicator =
    totalPages && totalPages > 0
      ? `${page} / ${totalPages}`
      : hasNext
        ? t('directory-pageLabel', { page })
        : `${page} / ${page}`;

  return createPortal(
    <nav className={styles.pagination} aria-label={ariaLabel ?? t('directory-pagerLabel')}>
      <button
        type="button"
        className={styles.pageBtn}
        disabled={disabled || !hasPrev}
        onClick={() => onChange(Math.max(1, page - 1))}
      >
        <ChevronLeft size={15} aria-hidden="true" />
        <span className={styles.btnLabel}>{t('common-previous')}</span>
      </button>
      <span className={styles.pageIndicator}>{indicator}</span>
      <button
        type="button"
        className={styles.pageBtn}
        disabled={disabled || !hasNext}
        onClick={() => onChange(page + 1)}
      >
        <span className={styles.btnLabel}>{t('common-next')}</span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>
    </nav>,
    slot
  );
}
