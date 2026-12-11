export function demoStore<T>(key: string, seed: () => T) {
  let memory = seed();
  return {
    read(): T {
      try {
        const saved = localStorage.getItem(key);
        if (saved) memory = JSON.parse(saved) as T;
      } catch { /* The demo also works when browser storage is blocked. */ }
      return structuredClone(memory);
    },
    write(value: T) {
      memory = structuredClone(value);
      try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
    },
    reset() {
      memory = seed();
      try { localStorage.removeItem(key); } catch {}
    },
  };
}

export const now = () => new Date().toISOString();
export const id = () => crypto.randomUUID();
export function integer(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Enter a whole number between ${min} and ${max}.`);
  }
  return value;
}
export function shortText(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`Enter text with 1 to ${max} characters.`);
  }
  return value.trim();
}
