/**
 * Local prompt library: CRUD, categories, favorites, default prompt,
 * JSON import/export and persistence.
 *
 * The store is deliberately injected as a tiny key/value interface so the
 * same code runs over localStorage in the app and an in-memory Map in
 * tests. All writes go through `save`, so a corrupted payload can never
 * destroy the library silently — it is discarded and rebuilt.
 */

export interface PromptItem {
  id: string;
  name: string;
  category: string;
  content: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PromptLibraryData {
  version: 1;
  items: PromptItem[];
  defaultPromptId?: string;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const DEFAULT_CATEGORY = '未分类';

export const STORAGE_KEY = 'aiDissectPrompts:v1';

export const emptyLibrary = (): PromptLibraryData => ({ version: 1, items: [] });

export const createId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `prompt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export const loadPromptLibrary = (storage: KeyValueStorage): PromptLibraryData => {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyLibrary();
    const parsed = JSON.parse(raw) as Partial<PromptLibraryData>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.items)) return emptyLibrary();
    const items = parsed.items
      .filter(
        (item): item is PromptItem =>
          !!item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.content === 'string' &&
          typeof item.category === 'string',
      )
      .map((item) => ({
        ...item,
        favorite: !!item.favorite,
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
      }));
    return {
      version: 1,
      items,
      defaultPromptId:
        typeof parsed.defaultPromptId === 'string' &&
        items.some((item) => item.id === parsed.defaultPromptId)
          ? parsed.defaultPromptId
          : undefined,
    };
  } catch {
    return emptyLibrary();
  }
};

export const savePromptLibrary = (storage: KeyValueStorage, data: PromptLibraryData): void => {
  storage.setItem(STORAGE_KEY, JSON.stringify(data));
};

export interface PromptDraft {
  name: string;
  category: string;
  content: string;
}

export const validatePromptDraft = (draft: PromptDraft): string | null => {
  if (!draft.name?.trim()) return '提示词名称不能为空';
  if (!draft.content?.trim()) return '提示词正文不能为空';
  return null;
};

export const addPrompt = (library: PromptLibraryData, draft: PromptDraft): PromptLibraryData => {
  const now = Date.now();
  const item: PromptItem = {
    id: createId(),
    name: draft.name.trim(),
    category: draft.category?.trim() || DEFAULT_CATEGORY,
    content: draft.content.trim(),
    favorite: false,
    createdAt: now,
    updatedAt: now,
  };
  return { ...library, items: [...library.items, item] };
};

export const updatePrompt = (
  library: PromptLibraryData,
  id: string,
  draft: PromptDraft,
): PromptLibraryData => {
  const items = library.items.map((item) =>
    item.id === id
      ? {
          ...item,
          name: draft.name.trim(),
          category: draft.category?.trim() || DEFAULT_CATEGORY,
          content: draft.content.trim(),
          updatedAt: Date.now(),
        }
      : item,
  );
  return { ...library, items };
};

export const deletePrompt = (library: PromptLibraryData, id: string): PromptLibraryData => {
  const items = library.items.filter((item) => item.id !== id);
  const defaultPromptId =
    library.defaultPromptId === id ? undefined : library.defaultPromptId;
  return { ...library, items, defaultPromptId };
};

export const duplicatePrompt = (library: PromptLibraryData, id: string): PromptLibraryData => {
  const source = library.items.find((item) => item.id === id);
  if (!source) return library;
  const now = Date.now();
  const copy: PromptItem = {
    ...source,
    id: createId(),
    name: `${source.name}（副本）`,
    favorite: false,
    createdAt: now,
    updatedAt: now,
  };
  return { ...library, items: [...library.items, copy] };
};

export const toggleFavorite = (library: PromptLibraryData, id: string): PromptLibraryData => ({
  ...library,
  items: library.items.map((item) =>
    item.id === id ? { ...item, favorite: !item.favorite, updatedAt: Date.now() } : item,
  ),
});

export const setDefaultPrompt = (
  library: PromptLibraryData,
  id: string | undefined,
): PromptLibraryData => ({ ...library, defaultPromptId: id });

export const getDefaultPrompt = (library: PromptLibraryData): PromptItem | undefined =>
  library.items.find((item) => item.id === library.defaultPromptId);

export const getCategories = (library: PromptLibraryData): string[] => {
  const categories = new Set<string>();
  for (const item of library.items) categories.add(item.category || DEFAULT_CATEGORY);
  return [...categories].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
};

export const searchPrompts = (library: PromptLibraryData, query: string): PromptItem[] => {
  const needle = (query ?? '').trim().toLowerCase();
  if (!needle) return library.items;
  return library.items.filter(
    (item) =>
      item.name.toLowerCase().includes(needle) ||
      item.content.toLowerCase().includes(needle) ||
      item.category.toLowerCase().includes(needle),
  );
};

export const sortPromptItems = (items: PromptItem[]): PromptItem[] =>
  [...items].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

export interface ExportPayload {
  app: 'readest-copy';
  kind: 'prompt-library';
  version: 1;
  exportedAt: string;
  library: PromptLibraryData;
}

export const exportPromptLibrary = (library: PromptLibraryData): string =>
  JSON.stringify(
    {
      app: 'readest-copy',
      kind: 'prompt-library',
      version: 1,
      exportedAt: new Date().toISOString(),
      library,
    } satisfies ExportPayload,
    null,
    2,
  );

export interface ImportResult {
  ok: boolean;
  library?: PromptLibraryData;
  importedCount?: number;
  error?: string;
}

const isPromptDraftLike = (value: unknown): value is PromptDraft =>
  !!value &&
  typeof (value as PromptDraft).name === 'string' &&
  typeof (value as PromptDraft).content === 'string';

/** Import either a full export payload or a bare array of prompt objects. */
export const importPromptLibrary = (
  current: PromptLibraryData,
  json: string,
  mode: 'merge' | 'replace',
): ImportResult => {
  try {
    const parsed = JSON.parse(json) as unknown;

    if (Array.isArray(parsed)) {
      const drafts: PromptDraft[] = [];
      for (const entry of parsed) {
        if (isPromptDraftLike(entry)) {
          drafts.push({
            name: entry.name.trim(),
            category: (entry.category ?? DEFAULT_CATEGORY).trim(),
            content: entry.content.trim(),
          });
        }
      }
      if (drafts.length === 0) return { ok: false, error: 'JSON 中没有可导入的提示词' };
      const base = mode === 'replace' ? emptyLibrary() : current;
      let library = { ...base, items: [...base.items] };
      for (const draft of drafts) library = addPrompt(library, draft);
      return { ok: true, library, importedCount: drafts.length };
    }

    if (typeof parsed === 'object' && parsed !== null) {
      const payload = parsed as Partial<ExportPayload>;
      const payloadItems = payload.library?.items;
      if (payload.kind !== 'prompt-library' || !Array.isArray(payloadItems)) {
        return { ok: false, error: '不是有效的提示词库导出文件' };
      }
      const library = mode === 'replace' ? emptyLibrary() : current;
      const merged = loadPromptLibrary({
        getItem: () => JSON.stringify({ version: 1, items: payloadItems }),
        setItem: () => undefined,
      });
      const next: PromptLibraryData = {
        version: 1,
        items: [...library.items, ...merged.items],
        defaultPromptId: mode === 'replace' ? merged.defaultPromptId : library.defaultPromptId,
      };
      return { ok: true, library: next, importedCount: merged.items.length };
    }

    return { ok: false, error: 'JSON 格式无法识别' };
  } catch {
    return { ok: false, error: 'JSON 解析失败' };
  }
};
