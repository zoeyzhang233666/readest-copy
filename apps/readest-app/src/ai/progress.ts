/**
 * Per-book 拆书进度 persistence.
 *
 * Chapter states are tracked as three disjoint buckets:
 *   - copied:   the user has copied the chapter (automatically set).
 *   - analyzed: the user has finished analyzing it (only set by explicit
 *               user action — copying is NOT analyzing).
 *   - untouched: everything else.
 *
 * Progress is keyed by book hash (the same hash Readest uses for library
 * entries) so it survives closing the app and switching books. Like the
 * prompt library, the store is injected to keep this module testable and
 * decoupled from any particular storage backend.
 */

export interface BookDissectProgress {
  copied: number[];
  analyzed: number[];
  /** Last copied range, e.g. "1-10". */
  lastRange?: string;
  /** Chapters per batch the user last used. */
  batchSize?: number;
  /** 0-based index the next batch should start at. */
  nextBatchStart?: number;
}

export interface DissectProgressData {
  version: 1;
  books: Record<string, BookDissectProgress>;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const PROGRESS_STORAGE_KEY = 'aiDissectProgress:v1';

export const emptyProgress = (): DissectProgressData => ({ version: 1, books: {} });

export const loadProgress = (storage: KeyValueStorage): DissectProgressData => {
  try {
    const raw = storage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw) as Partial<DissectProgressData>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.books !== 'object' ||
      parsed.books === null
    ) {
      return emptyProgress();
    }
    const books: Record<string, BookDissectProgress> = {};
    for (const [hash, entry] of Object.entries(parsed.books)) {
      if (!entry || typeof entry !== 'object') continue;
      books[hash] = {
        copied: sanitizeIndices(entry.copied),
        analyzed: sanitizeIndices(entry.analyzed),
        lastRange: typeof entry.lastRange === 'string' ? entry.lastRange : undefined,
        batchSize:
          typeof entry.batchSize === 'number' && entry.batchSize > 0 ? entry.batchSize : undefined,
        nextBatchStart:
          typeof entry.nextBatchStart === 'number' && entry.nextBatchStart >= 0
            ? entry.nextBatchStart
            : undefined,
      };
    }
    return { version: 1, books };
  } catch {
    return emptyProgress();
  }
};

const sanitizeIndices = (value: unknown): number[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((n): n is number => Number.isInteger(n) && n >= 0))].sort(
        (a, b) => a - b,
      )
    : [];

export const saveProgress = (storage: KeyValueStorage, data: DissectProgressData): void => {
  storage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(data));
};

export const getBookProgress = (data: DissectProgressData, bookHash: string): BookDissectProgress =>
  data.books[bookHash] ?? { copied: [], analyzed: [] };

export const upsertBookProgress = (
  data: DissectProgressData,
  bookHash: string,
  patch: Partial<BookDissectProgress>,
): DissectProgressData => {
  const current = getBookProgress(data, bookHash);
  return {
    ...data,
    books: {
      ...data.books,
      [bookHash]: {
        copied: patch.copied ?? current.copied,
        analyzed: patch.analyzed ?? current.analyzed,
        lastRange: patch.lastRange !== undefined ? patch.lastRange : current.lastRange,
        batchSize: patch.batchSize !== undefined ? patch.batchSize : current.batchSize,
        nextBatchStart:
          patch.nextBatchStart !== undefined ? patch.nextBatchStart : current.nextBatchStart,
      },
    },
  };
};

export const markCopied = (
  data: DissectProgressData,
  bookHash: string,
  indices: number[],
): DissectProgressData => {
  const current = getBookProgress(data, bookHash);
  const copied = [...new Set([...current.copied, ...indices])].sort((a, b) => a - b);
  return upsertBookProgress(data, bookHash, { copied });
};

export const markAnalyzed = (
  data: DissectProgressData,
  bookHash: string,
  indices: number[],
  analyzed: boolean,
): DissectProgressData => {
  const current = getBookProgress(data, bookHash);
  const set = new Set(current.analyzed);
  for (const index of indices) {
    if (analyzed) set.add(index);
    else set.delete(index);
  }
  return upsertBookProgress(data, bookHash, { analyzed: [...set].sort((a, b) => a - b) });
};

export const resetBookProgress = (
  data: DissectProgressData,
  bookHash: string,
): DissectProgressData => {
  const books = { ...data.books };
  delete books[bookHash];
  return { ...data, books };
};

export interface DissectProgressStats {
  total: number;
  copiedCount: number;
  analyzedCount: number;
  /** Chapters analyzed as a fraction of the total, 0-100. */
  percent: number;
  lastRange?: string;
  nextRange?: string;
}

/**
 * Aggregate stats for a book. `total` is the authoritative chapter count;
 * indices past it are ignored.
 */
export const computeProgressStats = (
  data: DissectProgressData,
  bookHash: string,
  total: number,
): DissectProgressStats => {
  const progress = getBookProgress(data, bookHash);
  const validCopied = progress.copied.filter((i) => i >= 0 && i < total).length;
  const validAnalyzed = progress.analyzed.filter((i) => i >= 0 && i < total).length;
  const percent = total > 0 ? Math.round((validAnalyzed / total) * 100) : 0;
  return {
    total,
    copiedCount: validCopied,
    analyzedCount: validAnalyzed,
    percent,
    lastRange: progress.lastRange,
    nextRange:
      progress.nextBatchStart !== undefined && progress.batchSize
        ? describeRange(progress.nextBatchStart, progress.batchSize, total)
        : undefined,
  };
};

const describeRange = (start: number, size: number, total: number): string => {
  if (total <= 0 || start >= total) return '';
  const clampedStart = Math.min(start, total - 1);
  const end = Math.min(clampedStart + size, total);
  const first = clampedStart + 1;
  return first === end ? `${first}` : `${first}-${end}`;
};

