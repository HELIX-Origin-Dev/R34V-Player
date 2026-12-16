import { X } from 'lucide-react';
import type { AppSettings, AuthState, FilterChip, HardFilterSettings } from '@shared/types';
import { effectiveBlockedIds } from '@shared/hardFilter';
import { useI18n } from '../i18n/I18nProvider';
import { CommaListField, NumberField, Panel, Row, Toggle } from './formAtoms';
import styles from './settings.module.scss';

interface HardFilterPageProps {
  settings: AppSettings;
  authState: AuthState | null;
  onChange: (next: HardFilterSettings) => void;
}

function ChipList({
  title,
  chips,
  onRemove,
}: {
  title: string;
  chips: FilterChip[];
  onRemove: (chip: FilterChip) => void;
}) {
  const { t } = useI18n();
  return (
    <div className={styles.chipGroup}>
      <span className={styles.chipGroupTitle}>
        {title} ({chips.length})
      </span>
      {chips.length === 0 ? (
        <span className={styles.chipEmpty}>{t('hardFilter-noneYet')}</span>
      ) : (
        <div className={styles.chipRow}>
          {chips.map((chip) => (
            <span key={`${chip.id}-${chip.label}`} className={styles.chip}>
              {chip.label}
              <button
                type="button"
                className={styles.chipRemove}
                aria-label={t('hardFilter-removeChip', { label: chip.label })}
                onClick={() => onRemove(chip)}
              >
                <X size={12} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Hard-filter settings panel (hosted inside Settings, per the standard
 * shell pattern — filters are a settings surface, not a route). Two
 * layers: server skip tokens + authoritative client removal; account
 * site filters merge when sync is on.
 */
export default function HardFilterPage({ settings, authState, onChange }: HardFilterPageProps) {
  const { t } = useI18n();
  const hf = settings.hardFilter;
  const effective = effectiveBlockedIds(hf, authState?.accountFilters ?? null);
  const accountCount =
    hf.syncAccountFilters && authState?.accountFilters.loggedIn
      ? effective.tagIds.length +
        effective.categoryIds.length +
        effective.modelIds.length +
        effective.uploaderIds.length -
        (hf.blockedTags.length + hf.blockedCategories.length + hf.blockedModels.length + hf.blockedUploaderIds.length)
      : 0;

  const patch = (next: Partial<HardFilterSettings>) => onChange({ ...hf, ...next });
  const removeFrom =
    (key: 'blockedTags' | 'blockedCategories' | 'blockedModels' | 'requiredTags') =>
    (chip: FilterChip) =>
      patch({ [key]: hf[key].filter((c) => c.id !== chip.id) });

  return (
    <Panel title={t('hardFilter-title')} id="settings-filters" className={styles.colFull}>
      <Row label={t('hardFilter-enabled')} hint={t('hardFilter-enabledHint')}>
        <Toggle label={t('hardFilter-enabled')} checked={hf.enabled} onChange={(v) => patch({ enabled: v })} />
      </Row>
      <Row label={t('hardFilter-sync')} hint={t('hardFilter-syncHint')}>
        <Toggle
          label={t('hardFilter-sync')}
          checked={hf.syncAccountFilters}
          onChange={(v) => patch({ syncAccountFilters: v })}
        />
      </Row>
      {accountCount > 0 && (
        <p className={styles.note}>
          {t('hardFilter-accountMerged', { count: accountCount })}
        </p>
      )}
      <Row label={t('hardFilter-keywords')} hint={t('hardFilter-keywordsHint')}>
        <CommaListField
          label={t('hardFilter-keywords')}
          values={hf.mutedKeywords}
          onCommit={(v) => patch({ mutedKeywords: v })}
        />
      </Row>
      <Row label={t('hardFilter-minDuration')} hint={t('hardFilter-minDurationHint')}>
        <NumberField
          label={t('hardFilter-minDurationLabel')}
          value={hf.minDurationSec}
          min={0}
          onCommit={(v) => patch({ minDurationSec: Math.floor(v) })}
        />
      </Row>
      <Row label={t('hardFilter-maxDuration')} hint={t('hardFilter-maxDurationHint')}>
        <NumberField
          label={t('hardFilter-maxDurationLabel')}
          value={hf.maxDurationSec}
          min={0}
          onCommit={(v) => patch({ maxDurationSec: Math.floor(v) })}
        />
      </Row>
      <Row label={t('hardFilter-minRating')} hint={t('hardFilter-minRatingHint')}>
        <NumberField
          label={t('hardFilter-minRatingLabel')}
          value={hf.minRatingPct}
          min={0}
          max={100}
          onCommit={(v) => patch({ minRatingPct: Math.floor(v) })}
        />
      </Row>

      <ChipList title={t('hardFilter-blockedTags')} chips={hf.blockedTags} onRemove={removeFrom('blockedTags')} />
      <ChipList title={t('hardFilter-requiredTags')} chips={hf.requiredTags} onRemove={removeFrom('requiredTags')} />
      <ChipList
        title={t('hardFilter-blockedCategories')}
        chips={hf.blockedCategories}
        onRemove={removeFrom('blockedCategories')}
      />
      <ChipList title={t('hardFilter-blockedModels')} chips={hf.blockedModels} onRemove={removeFrom('blockedModels')} />

      <div className={styles.chipGroup}>
        <span className={styles.chipGroupTitle}>
          {t('hardFilter-blockedUploaders')} ({hf.blockedUploaderIds.length})
        </span>
        {hf.blockedUploaderIds.length === 0 ? (
          <span className={styles.chipEmpty}>{t('hardFilter-noneBlocked')}</span>
        ) : (
          <div className={styles.chipRow}>
            {hf.blockedUploaderIds.map((id) => (
              <span key={id} className={styles.chip}>
                #{id}
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={t('hardFilter-removeUploader', { id: String(id) })}
                  onClick={() =>
                    patch({ blockedUploaderIds: hf.blockedUploaderIds.filter((u) => u !== id) })
                  }
                >
                  <X size={12} aria-hidden />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
      <p className={styles.note}>{t('hardFilter-manageHint')}</p>
    </Panel>
  );
}
