// Traduzioni: la chiave e' il testo inglese. Se manca una traduzione si vede l'inglese
// e la chiave finisce in `missing`, cosi' i test possono elencarle.
import it from './i18n/it';
import es from './i18n/es';
import fr from './i18n/fr';
import de from './i18n/de';

export type LangCode = 'en' | 'it' | 'es' | 'fr' | 'de';
export const LANGS: { code: LangCode; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'it', name: 'Italiano' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
];
const DICT: Record<LangCode, Record<string, string>> = { en: {}, it, es, fr, de };
export const missing = new Set<string>();
if (typeof window !== "undefined") (window as any).__i18nMissing = missing;
let cur: LangCode = 'en';
export const getLang = () => cur;

export function detectLang(saved: string | null): LangCode {
  const ok = (c: string | null | undefined): c is LangCode => !!c && c in DICT;
  if (ok(saved)) return saved;
  const nav = ((typeof navigator !== 'undefined' && navigator.language) || 'en').slice(0, 2).toLowerCase();
  return ok(nav) ? nav : 'en';
}
export function setLang(c: LangCode) {
  cur = c in DICT ? c : 'en';
  document.documentElement.lang = cur;
}
export function t(key: string, vars?: Record<string, string | number>): string {
  let s = key;
  if (cur !== 'en') { const v = DICT[cur][key]; if (v === undefined) missing.add(key); else s = v; }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}
export const plural = (one: string, many: string, n: number) => t(n === 1 ? one : many, { n });

// Testi statici dell'HTML: l'inglese originale (innerHTML) e' la chiave, memorizzata al primo passaggio.
type K = HTMLElement & { _k?: string; _p?: string; _a?: string };
export function applyStatic(root: ParentNode = document) {
  root.querySelectorAll<K>('[data-i18n]').forEach(el => { el._k ??= el.innerHTML.trim(); el.innerHTML = t(el._k); });
  root.querySelectorAll<K & HTMLInputElement>('[data-i18n-ph]').forEach(el => { el._p ??= el.getAttribute('placeholder') || ''; el.placeholder = t(el._p); });
  root.querySelectorAll<K>('[data-i18n-aria]').forEach(el => { el._a ??= el.getAttribute('aria-label') || ''; el.setAttribute('aria-label', t(el._a)); });
}
