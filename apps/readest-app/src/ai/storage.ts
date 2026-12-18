import type { KeyValueStorage } from './progress';
import type { KeyValueStorage as PromptKeyValueStorage } from './promptLibrary';

/**
 * localStorage-backed store. In the Tauri builds localStorage is persisted by
 * the WebView on disk, so the prompt library and per-book progress survive
 * restarts without touching the app's file-based settings.
 */
const makeLocalStorage = (): PromptKeyValueStorage => ({
  getItem: (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Quota or privacy mode: the caller already surfaces a toast on failure.
    }
  },
});

export const promptStorage: PromptKeyValueStorage = makeLocalStorage();
export const progressStorage: KeyValueStorage = makeLocalStorage();
