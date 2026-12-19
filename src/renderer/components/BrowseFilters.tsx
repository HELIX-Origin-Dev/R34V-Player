import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import type { TaxonomyKind, TaxonomySuggestion } from '@shared/types';
import { formatDuration } from '@shared/format';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/index';
import styles from './BrowseFilters.module.scss';

/**
 * Browse filters bar — our version of the site's filter toolbar
 * (All filters drawer reduced to focused popovers): Tags / Categories /
 * Artists autocomplete multi-selects, Type groups, Date added and
 * Duration presets, Quality + Uploaders — plus active-filter chips.
 * Values ride the catalog route (see route.ts) and map 1:1 onto the
 * site query parameters `buildFeedUrl` emits.
 */

export interface BrowseFilterValues {
  tagIds: string;
  categoryIds: string;
  modelIds: string;
  flag1: string;
  isHd: string;
  flag2: string;
  postDateFrom: string;
  postDateTo: string;
  durationFrom: string;
  durationTo: string;
}

const EMPTY: BrowseFilterValues = {
  tagIds: '', categoryIds: '', modelIds: '', flag1: '', isHd: '', flag2: '',
  postDateFrom: '', postDateTo: '', durationFrom: '', durationTo: '',
};

/** Site list `data-groups` (2026-12-16): flag1 group ids by label key. */
const GROUPS: Array<{ id: string; labelKey: MessageKey }> = [
  { id: '2109', labelKey: 'browse-groupStraight' },
  { id: '192', labelKey: 'browse-groupGay' },
  { id: '15', labelKey: 'browse-groupFuta' },
  { id: '4747', labelKey: 'browse-groupMusic' },
  { id: '1821', labelKey: 'browse-groupIwara' },
];

const DATE_PRESETS: Array<{ code: string; labelKey: MessageKey }> = [
  { code: '', labelKey: 'browse-anyTime' },
  { code: '1', labelKey: 'browse-past24h' },
  { code: '2', labelKey: 'browse-past2d' },
  { code: '3', labelKey: 'browse-pastWeek' },
  { code: '4', labelKey: 'browse-pastMonth' },
  { code: '5', labelKey: 'browse-past3m' },
  { code: '6', labelKey: 'browse-pastYear' },
];

const DURATION_PRESETS: Array<{ from: string; to: string; labelKey: MessageKey }> = [
  { from: '', to: '', labelKey: 'browse-anyDuration' },
  { from: '', to: '60', labelKey: 'browse-under1m' },
  { from: '60', to: '300', labelKey: 'browse-1to5m' },
  { from: '300', to: '1200', labelKey: 'browse-5to20m' },
  { from: '1200', to: '', labelKey: 'browse-over20m' },
];

const QUALITY_PRESETS: Array<{ code: string; labelKey: MessageKey }> = [
  { code: '', labelKey: 'browse-qualityAny' },
  { code: '1', labelKey: 'browse-hd720' },
  { code: '2', labelKey: 'browse-fhd1080' },
  { code: '3', labelKey: 'browse-4k' },
];

const UPLOADER_PRESETS: Array<{ code: string; labelKey: MessageKey }> = [
  { code: '', labelKey: 'browse-uploadersAny' },
  { code: '1', labelKey: 'browse-verified' },
  { code: '2', labelKey: 'browse-unverified' },
];

type PanelKind = 'tags' | 'categories' | 'artists' | 'type' | 'date' | 'duration' | 'more';

const KIND_OF: Record<Exclude<PanelKind, 'type' | 'date' | 'duration' | 'more'>, TaxonomyKind> = {
  tags: 'tags',
  categories: 'categories',
  artists: 'models',
};

/** Session label cache so chips keep titles across re-renders. */
const labelCache = new Map<string, string>();

function splitCsv(csv: string): string[] {
  return csv ? csv.split(',').filter(Boolean) : [];
}

function joinCsv(ids: string[]): string {
  return [...new Set(ids)].join(',');
}

interface BrowseFiltersProps {
  values: BrowseFilterValues;
  onChange: (next: BrowseFilterValues) => void;
}

export default function BrowseFilters({ values, onChange }: BrowseFiltersProps) {
  const { t } = useI18n();
  const [openPanel, setOpenPanel] = useState<PanelKind | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  // Close popovers on outside click / Escape.
  useEffect(() => {
    if (!openPanel) return;
    const onPointer = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) setOpenPanel(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenPanel(null); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [openPanel]);

  const patch = (next: Partial<BrowseFilterValues>) => onChange({ ...values, ...next });
  const toggle = (panel: PanelKind) => setOpenPanel((cur) => (cur === panel ? null : panel));

  const groupIds = splitCsv(values.flag1);
  const dateLabel = DATE_PRESETS.find((p) => p.code === values.postDateFrom)?.labelKey;
  const activeCount =
    splitCsv(values.tagIds).length +
    splitCsv(values.categoryIds).length +
    splitCsv(values.modelIds).length +
    groupIds.length +
    (values.postDateFrom ? 1 : 0) +
    (values.durationFrom || values.durationTo ? 1 : 0) +
    (values.isHd ? 1 : 0) +
    (values.flag2 ? 1 : 0);

  const chips = useMemo(() => {
    const out: Array<{ key: string; label: string; clear: () => void }> = [];
    const addTaxonomy = (csv: string, field: keyof BrowseFilterValues) => {
      for (const id of splitCsv(csv)) {
        out.push({
          key: `${field}:${id}`,
          label: labelCache.get(`${field}:${id}`) ?? `#${id}`,
          clear: () => patch({ [field]: joinCsv(splitCsv(values[field]).filter((x) => x !== id)) }),
        });
      }
    };
    addTaxonomy(values.tagIds, 'tagIds');
    addTaxonomy(values.categoryIds, 'categoryIds');
    addTaxonomy(values.modelIds, 'modelIds');
    for (const g of GROUPS) {
      if (groupIds.includes(g.id)) {
        out.push({
          key: `flag1:${g.id}`,
          label: t(g.labelKey),
          clear: () => patch({ flag1: joinCsv(groupIds.filter((x) => x !== g.id)) }),
        });
      }
    }
    if (values.postDateFrom && dateLabel) {
      out.push({
        key: 'date',
        label: t(dateLabel),
        clear: () => patch({ postDateFrom: '', postDateTo: '' }),
      });
    }
    const dur = DURATION_PRESETS.find(
      (p) => p.from === values.durationFrom && p.to === values.durationTo
    );
    if (values.durationFrom || values.durationTo) {
      let label: string;
      if (dur) {
        label = t(dur.labelKey);
      } else {
        const minSec = Number(values.durationFrom);
        const maxSec = Number(values.durationTo);
        const hasMin = Boolean(values.durationFrom) && Number.isFinite(minSec) && minSec > 0;
        const hasMax = Boolean(values.durationTo) && Number.isFinite(maxSec) && maxSec > 0;
        if (hasMin && hasMax) {
          label = t('browse-durationRange', {
            min: formatDuration(minSec),
            max: formatDuration(maxSec),
          });
        } else if (hasMin) {
          label = t('browse-durationAtLeast', { min: formatDuration(minSec) });
        } else {
          label = t('browse-durationAtMost', { max: formatDuration(maxSec) });
        }
      }
      out.push({
        key: 'duration',
        label,
        clear: () => patch({ durationFrom: '', durationTo: '' }),
      });
    }
    const quality = QUALITY_PRESETS.find((p) => p.code === values.isHd);
    if (values.isHd && quality) {
      out.push({ key: 'quality', label: t(quality.labelKey), clear: () => patch({ isHd: '' }) });
    }
    const uploader = UPLOADER_PRESETS.find((p) => p.code === values.flag2);
    if (values.flag2 && uploader) {
      out.push({ key: 'uploader', label: t(uploader.labelKey), clear: () => patch({ flag2: '' }) });
    }
    return out;
    // values changes are the trigger; patch closures read current values.
  }, [values]);

  const filterButton = (panel: PanelKind, label: string, active: boolean) => (
    <button
      type="button"
      className={active ? styles.btnActive : styles.btn}
      aria-expanded={openPanel === panel}
      aria-haspopup="dialog"
      onClick={() => toggle(panel)}
    >
      <span>{label}</span>
      {active && <span className={styles.badge} aria-hidden />}
      <ChevronDown size={13} aria-hidden className={styles.caret} />
    </button>
  );

  return (
    <div className={styles.wrap} ref={barRef}>
      <div className={styles.bar} role="toolbar" aria-label={t('browse-filters')}>
        <button
          type="button"
          className={styles.btnMain}
          aria-expanded={openPanel !== null}
          aria-haspopup="dialog"
          onClick={() => setOpenPanel(openPanel === null ? 'tags' : null)}
        >
          <SlidersHorizontal size={14} aria-hidden /> {t('browse-filters')}
          {activeCount > 0 && <span className={styles.countBadge}>{activeCount}</span>}
        </button>
        {filterButton('tags', t('browse-tags'), splitCsv(values.tagIds).length > 0)}
        {filterButton('categories', t('browse-categories'), splitCsv(values.categoryIds).length > 0)}
        {filterButton('artists', t('browse-artists'), splitCsv(values.modelIds).length > 0)}
        {filterButton('type', t('browse-type'), groupIds.length > 0)}
        {filterButton('date', t('browse-dateAdded'), Boolean(values.postDateFrom))}
        {filterButton('duration', t('browse-duration'), Boolean(values.durationFrom || values.durationTo))}
        {filterButton('more', t('browse-qualityUploaders'), Boolean(values.isHd || values.flag2))}
      </div>

      {openPanel !== null && (
        <div className={styles.popover} role="dialog" aria-label={t('browse-filters')}>
          {(openPanel === 'tags' || openPanel === 'categories' || openPanel === 'artists') && (
            <TaxonomyPanel
              kind={KIND_OF[openPanel]}
              field={openPanel === 'tags' ? 'tagIds' : openPanel === 'categories' ? 'categoryIds' : 'modelIds'}
              values={values}
              onChange={patch}
            />
          )}
          {openPanel === 'type' && (
            <div className={styles.optionList}>
              {GROUPS.map((g) => {
                const on = groupIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    className={on ? styles.optionOn : styles.option}
                    onClick={() =>
                      patch({
                        flag1: joinCsv(on ? groupIds.filter((x) => x !== g.id) : [...groupIds, g.id]),
                      })
                    }
                  >
                    <span className={styles.checkbox}>{on && <Check size={12} aria-hidden />}</span>
                    {t(g.labelKey)}
                  </button>
                );
              })}
            </div>
          )}
          {openPanel === 'date' && (
            <RadioList
              options={DATE_PRESETS.map((p) => ({ code: p.code, label: t(p.labelKey) }))}
              current={values.postDateFrom}
              onPick={(code) => patch({ postDateFrom: code, postDateTo: '' })}
            />
          )}
          {openPanel === 'duration' && (
            <DurationPanel
              durationFrom={values.durationFrom}
              durationTo={values.durationTo}
              onChange={(from, to) => patch({ durationFrom: from, durationTo: to })}
            />
          )}
          {openPanel === 'more' && (
            <div className={styles.moreGroups}>
              <div>
                <h3 className={styles.groupTitle}>{t('browse-quality')}</h3>
                <RadioList
                  options={QUALITY_PRESETS.map((p) => ({ code: p.code, label: t(p.labelKey) }))}
                  current={values.isHd}
                  onPick={(code) => patch({ isHd: code })}
                />
              </div>
              <div>
                <h3 className={styles.groupTitle}>{t('browse-uploaders')}</h3>
                <RadioList
                  options={UPLOADER_PRESETS.map((p) => ({ code: p.code, label: t(p.labelKey) }))}
                  current={values.flag2}
                  onPick={(code) => patch({ flag2: code })}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {chips.length > 0 && (
        <div className={styles.activeRow} aria-label={t('browse-filters')}>
          {chips.map((chip) => (
            <span key={chip.key} className={styles.chip}>
              {chip.label}
              <button
                type="button"
                className={styles.chipRemove}
                aria-label={t('browse-removeFilter', { label: chip.label })}
                onClick={chip.clear}
              >
                <X size={12} aria-hidden />
              </button>
            </span>
          ))}
          <button type="button" className={styles.clearAll} onClick={() => onChange(EMPTY)}>
            {t('browse-clearAll')}
          </button>
        </div>
      )}
    </div>
  );
}

function RadioList({
  options,
  current,
  onPick,
}: {
  options: Array<{ code: string; label: string }>;
  current: string;
  onPick: (code: string) => void;
}) {
  return (
    <div className={styles.optionList}>
      {options.map((option) => {
        const on = option.code === current;
        return (
          <button
            key={option.code || 'any'}
            type="button"
            role="radio"
            aria-checked={on}
            className={on ? styles.optionOn : styles.option}
            onClick={() => onPick(option.code)}
          >
            <span className={styles.radioDot}>{on && <Check size={12} aria-hidden />}</span>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function TaxonomyPanel({
  kind,
  field,
  values,
  onChange,
}: {
  kind: TaxonomyKind;
  field: 'tagIds' | 'categoryIds' | 'modelIds';
  values: BrowseFilterValues;
  onChange: (next: Partial<BrowseFilterValues>) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TaxonomySuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const desktop = window.desktop;
  const selectedIds = splitCsv(values[field]);

  useEffect(() => {
    const q = query.trim();
    if (!desktop || q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void desktop.api
        .suggestTaxonomy(kind, q)
        .then((items) => {
          if (cancelled) return;
          for (const item of items) labelCache.set(`${field}:${item.id}`, item.title);
          setResults(items);
        })
        .catch(() => !cancelled && setResults([]))
        .finally(() => !cancelled && setSearching(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [desktop, kind, query, field]);

  const toggleId = (item: TaxonomySuggestion) => {
    const id = String(item.id);
    labelCache.set(`${field}:${id}`, item.title);
    const next = selectedIds.includes(id)
      ? selectedIds.filter((x) => x !== id)
      : [...selectedIds, id];
    onChange({ [field]: joinCsv(next) });
  };

  return (
    <div className={styles.taxonomyPanel}>
      <input
        type="search"
        className={styles.searchInput}
        value={query}
        placeholder={t('browse-searchKind')}
        aria-label={t('browse-searchKind')}
        autoFocus
        onChange={(e) => setQuery(e.target.value)}
      />
      {searching && <p className={styles.hint}>{t('common-loading')}</p>}
      {!searching && query.trim().length >= 2 && results.length === 0 && (
        <p className={styles.hint}>{t('catalog-empty')}</p>
      )}
      <div className={styles.optionList}>
        {results.map((item) => {
          const on = selectedIds.includes(String(item.id));
          return (
            <button
              key={item.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              className={on ? styles.optionOn : styles.option}
              onClick={() => toggleId(item)}
            >
              <span className={styles.checkbox}>{on && <Check size={12} aria-hidden />}</span>
              {item.title}
            </button>
          );
        })}
      </div>
      {selectedIds.length > 0 && (
        <div className={styles.selectedRow}>
          {selectedIds.map((id) => (
            <span key={id} className={styles.chip}>
              {labelCache.get(`${field}:${id}`) ?? `#${id}`}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function secondsToMinutesInput(raw: string): string {
  if (!raw) return '';
  const sec = Number(raw);
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const mins = sec / 60;
  return Number.isInteger(mins) ? String(mins) : String(Number(mins.toFixed(2)));
}

function minutesInputToSeconds(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const mins = Number(trimmed);
  if (!Number.isFinite(mins) || mins <= 0) return '';
  return String(Math.round(mins * 60));
}

function DurationPanel({
  durationFrom,
  durationTo,
  onChange,
}: {
  durationFrom: string;
  durationTo: string;
  onChange: (from: string, to: string) => void;
}) {
  const { t } = useI18n();
  const [minDraft, setMinDraft] = useState(() => secondsToMinutesInput(durationFrom));
  const [maxDraft, setMaxDraft] = useState(() => secondsToMinutesInput(durationTo));

  useEffect(() => {
    setMinDraft(secondsToMinutesInput(durationFrom));
    setMaxDraft(secondsToMinutesInput(durationTo));
  }, [durationFrom, durationTo]);

  function applyCustom(event: FormEvent): void {
    event.preventDefault();
    let fromSec = minutesInputToSeconds(minDraft);
    let toSec = minutesInputToSeconds(maxDraft);
    if (fromSec && toSec && Number(fromSec) > Number(toSec)) {
      const tmp = fromSec;
      fromSec = toSec;
      toSec = tmp;
    }
    onChange(fromSec, toSec);
  }

  return (
    <div className={styles.durationPanel}>
      <RadioList
        options={DURATION_PRESETS.map((p) => ({
          code: `${p.from}-${p.to}`,
          label: t(p.labelKey),
        }))}
        current={`${durationFrom}-${durationTo}`}
        onPick={(code) => {
          const preset = DURATION_PRESETS.find((p) => `${p.from}-${p.to}` === code);
          onChange(preset?.from ?? '', preset?.to ?? '');
        }}
      />
      <form className={styles.durationCustom} onSubmit={applyCustom}>
        <h3 className={styles.groupTitle}>{t('browse-durationCustom')}</h3>
        <div className={styles.durationInputs}>
          <input
            type="number"
            min="0"
            step="any"
            className={styles.durationInput}
            value={minDraft}
            onChange={(e) => setMinDraft(e.target.value)}
            placeholder={t('browse-durationMin')}
            aria-label={t('browse-durationMin')}
          />
          <span className={styles.durationSep} aria-hidden>
            –
          </span>
          <input
            type="number"
            min="0"
            step="any"
            className={styles.durationInput}
            value={maxDraft}
            onChange={(e) => setMaxDraft(e.target.value)}
            placeholder={t('browse-durationMax')}
            aria-label={t('browse-durationMax')}
          />
        </div>
        <button type="submit" className={styles.durationApply}>
          {t('browse-durationApply')}
        </button>
      </form>
    </div>
  );
}
