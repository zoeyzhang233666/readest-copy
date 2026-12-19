/**
 * Batch windowing for 连续批次复制.
 *
 * A "batch" is a window of consecutive chapters of a fixed size. All
 * positions are 0-based indices unless the name says otherwise. The window
 * is always clamped to [0, totalCount), so the final batch of a book that
 * does not divide evenly by the batch size automatically covers the
 * remaining chapters.
 */

export interface BatchWindow {
  /** First chapter index in the window (0-based, inclusive). */
  start: number;
  /** One past the last chapter index in the window (exclusive). */
  end: number;
  /** Number of chapters in the window. */
  size: number;
}

export interface BatchInput {
  /** 0-based index the current window starts at. */
  currentStart: number;
  /** Requested batch size (chapters per batch). */
  batchSize: number;
  /** Total number of chapters in the book. */
  totalCount: number;
}

const clampStart = (start: number, totalCount: number, batchSize: number): number => {
  if (totalCount <= 0) return 0;
  const size = Math.max(1, batchSize);
  const lastStart = Math.max(0, Math.floor((totalCount - 1) / size) * size);
  if (start >= totalCount) return lastStart;
  if (start < 0) return 0;
  return Math.min(start, lastStart);
};

export const computeBatchWindow = ({
  currentStart,
  batchSize,
  totalCount,
}: BatchInput): BatchWindow => {
  if (totalCount <= 0) return { start: 0, end: 0, size: 0 };
  const size = Math.max(1, batchSize);
  const start = clampStart(currentStart, totalCount, size);
  const end = Math.min(start + size, totalCount);
  return { start, end, size: end - start };
};

export const nextBatch = (input: BatchInput): BatchWindow => {
  const { batchSize, totalCount } = input;
  const current = computeBatchWindow(input);
  if (current.end >= totalCount) return current;
  return computeBatchWindow({ currentStart: current.end, batchSize, totalCount });
};

export const previousBatch = (input: BatchInput): BatchWindow => {
  const { batchSize, totalCount } = input;
  const current = computeBatchWindow(input);
  if (current.start <= 0) return current;
  return computeBatchWindow({
    currentStart: Math.max(0, current.start - Math.max(1, batchSize)),
    batchSize,
    totalCount,
  });
};

/** 0-based indices covered by the window, in reading order. */
export const batchIndices = (window: BatchWindow): number[] => {
  const indices: number[] = [];
  for (let i = window.start; i < window.end; i += 1) indices.push(i);
  return indices;
};

/** 1-based display range of the window, e.g. "11-20" or "21". */
export const batchDisplayRange = (window: BatchWindow): string => {
  if (window.size === 0) return '';
  const first = window.start + 1;
  const last = window.end;
  return first === last ? `${first}` : `${first}-${last}`;
};
