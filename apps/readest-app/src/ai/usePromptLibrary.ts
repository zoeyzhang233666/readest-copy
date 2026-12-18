import { useCallback, useMemo, useState } from 'react';
import {
  addPrompt,
  deletePrompt,
  duplicatePrompt,
  getDefaultPrompt,
  importPromptLibrary,
  loadPromptLibrary,
  savePromptLibrary,
  searchPrompts,
  setDefaultPrompt,
  sortPromptItems,
  toggleFavorite,
  updatePrompt,
  type PromptDraft,
  type PromptItem,
  type PromptLibraryData,
} from './promptLibrary';
import { promptStorage } from './storage';

export interface UsePromptLibrary {
  library: PromptLibraryData;
  items: PromptItem[];
  defaultPrompt: PromptItem | undefined;
  createPrompt: (draft: PromptDraft) => void;
  editPrompt: (id: string, draft: PromptDraft) => void;
  removePrompt: (id: string) => void;
  duplicatePromptById: (id: string) => void;
  toggleFavoriteById: (id: string) => void;
  makeDefault: (id: string | undefined) => void;
  importJson: (json: string, mode: 'merge' | 'replace') => { ok: boolean; error?: string };
  filter: (query: string) => PromptItem[];
}

export const usePromptLibrary = (): UsePromptLibrary => {
  const [library, setLibrary] = useState<PromptLibraryData>(() => loadPromptLibrary(promptStorage));

  const persist = useCallback((next: PromptLibraryData) => {
    setLibrary(next);
    savePromptLibrary(promptStorage, next);
  }, []);

  const createPrompt = useCallback(
    (draft: PromptDraft) => persist(addPrompt(library, draft)),
    [library, persist],
  );
  const editPrompt = useCallback(
    (id: string, draft: PromptDraft) => persist(updatePrompt(library, id, draft)),
    [library, persist],
  );
  const removePrompt = useCallback(
    (id: string) => persist(deletePrompt(library, id)),
    [library, persist],
  );
  const duplicatePromptById = useCallback(
    (id: string) => persist(duplicatePrompt(library, id)),
    [library, persist],
  );
  const toggleFavoriteById = useCallback(
    (id: string) => persist(toggleFavorite(library, id)),
    [library, persist],
  );
  const makeDefault = useCallback(
    (id: string | undefined) => persist(setDefaultPrompt(library, id)),
    [library, persist],
  );
  const importJson = useCallback(
    (json: string, mode: 'merge' | 'replace') => {
      const result = importPromptLibrary(library, json, mode);
      if (result.ok && result.library) persist(result.library);
      return { ok: result.ok, error: result.error };
    },
    [library, persist],
  );
  const filter = useCallback(
    (query: string) => sortPromptItems(searchPrompts(library, query)),
    [library],
  );

  const items = useMemo(() => sortPromptItems(library.items), [library.items]);
  const defaultPrompt = useMemo(() => getDefaultPrompt(library), [library]);

  return {
    library,
    items,
    defaultPrompt,
    createPrompt,
    editPrompt,
    removePrompt,
    duplicatePromptById,
    toggleFavoriteById,
    makeDefault,
    importJson,
    filter,
  };
};
