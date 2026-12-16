/**
 * Message registry and translation, on Project Fluent (`@fluent/bundle`).
 *
 * One `.ftl` catalogue per locale under `locales/`; Fluent handles
 * interpolation, CLDR plural-category selection (`Intl.PluralRules`
 * under the hood), and text reordering — the reasons Fluent is the org
 * standard over hand-rolled catalogues. A locale that lags behind falls
 * back per-message to English, so partial catalogues always ship.
 *
 * The shipped locale set is scoped to what the site behind the app
 * supports (see `SUPPORTED_LOCALES` in `@shared/types`): rule34video.com
 * is English-only today, so only `en` ships; adding a locale later means
 * adding its `.ftl` file, registering its bundle below, and extending
 * the shared type.
 *
 * Call sites use plain parameter names — `t('key', { count: 3 })` feeds
 * Fluent's `$count` variable (and its plural select expression).
 */
import { FluentBundle, FluentResource } from '@fluent/bundle';
import type { SupportedLocale } from '@shared/types';
import type { MessageKey } from './locales/en';
import enFtl from './locales/en.ftl?raw';

export type { MessageKey };

export type TFunction = (key: MessageKey, params?: Record<string, string | number>) => string;

const BUNDLE_SOURCES: Record<SupportedLocale, string> = {
  en: enFtl,
};

function makeBundle(locale: SupportedLocale): FluentBundle {
  // useIsolating off: bidi isolates around placeables would pollute
  // same-direction UI text with invisible marks; re-enable per-locale
  // if mixed-direction catalogues ever ship.
  const bundle = new FluentBundle(locale, { useIsolating: false });
  const errors = bundle.addResource(new FluentResource(BUNDLE_SOURCES[locale] ?? BUNDLE_SOURCES.en));
  for (const error of errors) {
    console.error(`[i18n] ${locale} catalogue parse error:`, error);
  }
  return bundle;
}

const bundles = new Map<SupportedLocale, FluentBundle>();
function bundleFor(locale: SupportedLocale): FluentBundle {
  let bundle = bundles.get(locale);
  if (!bundle) {
    bundle = makeBundle(locale);
    bundles.set(locale, bundle);
  }
  return bundle;
}

/**
 * Display label for a locale code in pickers: the language's own name
 * for itself (autonym, from CLDR via `Intl.DisplayNames`) plus the
 * code when they differ, e.g. `日本語 (ja)`. Falls back to the bare
 * code on runtimes without DisplayNames data.
 */
export function localeLabel(code: SupportedLocale): string {
  try {
    const autonym = new Intl.DisplayNames([code], { type: 'language' }).of(code);
    if (!autonym || autonym === code) return code;
    return `${autonym} (${code})`;
  } catch {
    return code;
  }
}

/**
 * A translator bound to one locale. Typed keys make missing entries
 * unreachable at compile time; a message missing from the selected
 * catalogue falls back to English, and a message missing everywhere
 * surfaces as its id (visible, never silent).
 */
export function makeT(locale: SupportedLocale): TFunction {
  const bundle = bundleFor(locale);
  const fallback = locale === 'en' ? bundle : bundleFor('en');
  return (key, params) => {
    const message = bundle.getMessage(key) ?? fallback.getMessage(key);
    if (!message || !message.value) return String(key);
    return bundle.formatPattern(message.value, params ?? {});
  };
}
