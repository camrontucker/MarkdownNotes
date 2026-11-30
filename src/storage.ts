import { useEffect, useState } from 'react';

function readList<T>(key: string, defaults: Partial<T>): T[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? '[]') as T[];
    return parsed.map((item) => ({ ...defaults, ...item }));
  } catch {
    return [];
  }
}

/** A list persisted to localStorage; `defaults` fills fields missing from older saved data. */
export function useStoredList<T>(key: string, defaults: Partial<T>, seed: () => T[] = () => []) {
  const [items, setItems] = useState<T[]>(() => {
    const stored = readList(key, defaults);
    return stored.length > 0 ? stored : seed();
  });

  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(items));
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
