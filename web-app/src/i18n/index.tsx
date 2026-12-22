import { type ReactNode, createContext, useContext, useEffect, useMemo, useState } from 'react';
import { type MessageKey, en } from './en';
import { tr } from './tr';

export type Language = 'tr' | 'en';
type Values = Record<string, string | number>;
/** Messages that exist in a singular and a plural form. */
type PluralKey = { [K in MessageKey]: K extends `${infer Base}_other` ? (`${Base}_one` extends MessageKey ? Base : never) : never }[MessageKey];

const MESSAGES = { tr, en };
const STORAGE_KEY = 'language';

export function startLanguage(saved: string | null, preferred: readonly string[]): Language {
  if (saved === 'tr' || saved === 'en') return saved;
  const first = preferred.map((l) => l.slice(0, 2).toLowerCase()).find((l) => l === 'tr' || l === 'en');
  return first === 'tr' ? 'tr' : 'en';
}

export function makeTranslator(language: Language) {
  const plural = new Intl.PluralRules(language);
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const fill = (text: string, values: Values) =>
    text.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = values[name] ?? '';
      return typeof value === 'number' ? number.format(value) : value;
    });
  return {
    language,
    t: (key: MessageKey, values: Values = {}) => fill(MESSAGES[language][key], values),
    count: (key: PluralKey, n: number) =>
      fill(MESSAGES[language][`${key}_${plural.select(n) === 'one' ? 'one' : 'other'}` as MessageKey], { n }),
    number: (n: number) => number.format(n),
    date: (iso: string, withTime = false) =>
      new Intl.DateTimeFormat(language, {
        dateStyle: 'medium',
        ...(withTime ? { timeStyle: 'short' } : { timeZone: 'UTC' }),
      }).format(new Date(iso)),
    distance: (metres: number) =>
      metres < 1000
        ? `${number.format(Math.max(10, Math.round(metres / 10) * 10))} m`
        : `${number.format(Math.round(metres / 100) / 10)} km`,
  };
}

export type Translator = ReturnType<typeof makeTranslator> & { setLanguage: (language: Language) => void };

const Context = createContext<Translator | null>(null);

function readSaved(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function LanguageProvider({ children, initial }: { children: ReactNode; initial?: Language }) {
  const [language, setLanguage] = useState(() => initial ?? startLanguage(readSaved(), navigator.languages));
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const value = useMemo(
    () => ({
      ...makeTranslator(language),
      setLanguage: (next: Language) => {
        setLanguage(next);
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Private browsing may refuse storage. The choice then lasts until the page closes.
        }
      },
    }),
    [language],
  );
  return <Context value={value}>{children}</Context>;
}

export function useI18n(): Translator {
  const value = useContext(Context);
  if (!value) throw new Error('useI18n needs a LanguageProvider');
  return value;
}
