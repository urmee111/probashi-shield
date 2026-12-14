import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import bn from './bn';
import en from './en';
import { safetyEn, safetyBn } from './safety';

const dictionaries = { en: { ...en, ...safetyEn }, bn: { ...bn, ...safetyBn } };
// Holds a language only once the person has picked it. The earlier key, ps_lang, was filled from the phone's
// language on the first visit, so it cannot tell a choice from a guess and is not read. index.html reads this too.
const STORAGE_KEY = 'ps_lang_choice';
const I18nContext = createContext(null);

// Bangla unless English was chosen: most workers' phones are set to English, so the phone's language misleads.
function initialLanguage() {
  try { return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'bn'; } catch { return 'bn'; }
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(initialLanguage);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next) => {
    const value = next === 'en' ? 'en' : 'bn';
    setLangState(value);
    try { localStorage.setItem(STORAGE_KEY, value); } catch { /* storage may be blocked */ }
  }, []);

  // Looks up a key in the active language, then English, then `fallback`.
  const t = useCallback((key, vars = {}, fallback) => {
    const template = dictionaries[lang][key] ?? dictionaries.en[key] ?? fallback ?? key;
    return template.replace(/\{(\w+)\}/g, (match, name) => (vars[name] ?? match));
  }, [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
