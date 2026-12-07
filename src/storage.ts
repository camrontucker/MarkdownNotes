import { useEffect, useState } from 'react';

function readList<T>(key: string, defaults: Partial<T>): T[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]') as T[];
    return parsed.map((item) => ({ ...defaults, ...item }));
  } catch {
    return [];
  }
}

/**
 * A list persisted to localStorage; `defaults` fills fields missing from older saved data.
 * `toSaved` turns the list into what's saved, when that differs from what's kept in memory.
 */
export function useStoredList<T>(key: string, defaults: Partial<T>, seed: () => T[] = () => [], toSaved: (items: T[]) => T[] = (items) => items) {
  const [items, setItems] = useState<T[]>(() => {
    const stored = readList(key, defaults);
    return stored.length > 0 ? stored : seed();
  });

  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(toSaved(items)));
    // toSaved is fixed for a list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, items]);

  return [items, setItems] as const;
}

export function useStoredNumber(key: string, fallback: number) {
  const [value, setValue] = useState(() => Number(localStorage.getItem(key)) || fallback);

  useEffect(() => {
    localStorage.setItem(key, String(value));
  }, [key, value]);

  return [value, setValue] as const;
}

export function useStoredString(key: string, fallback: string) {
  const [value, setValue] = useState(() => localStorage.getItem(key) ?? fallback);

  useEffect(() => {
    localStorage.setItem(key, value);
  }, [key, value]);

  return [value, setValue] as const;
}

export function useStoredBoolean(key: string, fallback: boolean) {
  const [value, setValue] = useState(() => {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : stored === 'true';
  });

  useEffect(() => {
    localStorage.setItem(key, String(value));
  }, [key, value]);

  return [value, setValue] as const;
}
