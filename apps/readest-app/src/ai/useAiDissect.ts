import { useCallback, useEffect, useMemo, useState } from 'react';
import { useBookData } from '@/store/bookDataStore';
import { useBookProgress } from '@/store/readerProgressStore';
import { writeTextToClipboard } from '@/utils/clipboard';
import { eventDispatcher } from '@/utils/event';
import { extractBookChapters, getFullBookText, type BookText } from './bookAdapter';
import { reSplitChapters, validateCustomChapterRegex, type CustomChapter } from './customToc';
import {
  computeBatchWindow,
  nextBatch,
  previousBatch,
  batchIndices,
  batchDisplayRange,
} from './batch';
import { formatChapterRange, parseChapterRange } from './chapterRange';
import { assembleCopyText, type ChapterBlock } from './promptTemplate';
import { computeCopyStats, type CopyStats } from './stats';
import {
  computeProgressStats,
  getBookProgress,
  loadProgress,
  markAnalyzed,
  markCopied,
  resetBookProgress,
  saveProgress,
  upsertBookProgress,
  type DissectProgressData,
} from './progress';
import { progressStorage } from './storage';

const DEFAULT_BATCH_SIZE = 10;

export interface ChapterEntry {
  title: string;
  content: string;
  href?: string;
}

export interface AiDissectState {
  /** Copy-able chapters from the book's TOC (or custom re-split). */
  chapters: ChapterEntry[];
  loading: boolean;
  error: string | null;
  warnings: string[];
  selected: number[];
  rangeInput: string;
  batchSize: number;
  batchStart: number;
  includePrompt: boolean;
  promptId: string;
  promptBody: string;
  includeTitles: boolean;
  format: 'plain' | 'markdown';
  customMode: boolean;
  customPattern: string;
  fullText: string | null;
  progress: DissectProgressData;
}

export interface AiDissectActions {
  setRangeInput: (value: string) => void;
  applyRange: () => void;
  selectOnly: (indices: number[]) => void;
  toggleChapter: (index: number, additive: boolean) => void;
  selectAll: () => void;
  clearSelection: () => void;
  invertSelection: () => void;
  setBatchSize: (size: number) => void;
  setBatchStart: (start: number) => void;
  goPrevBatch: () => void;
  goNextBatch: () => void;
  goNextBatchAndCopy: () => Promise<void>;
  setIncludePrompt: (value: boolean) => void;
  setPromptId: (id: string) => void;
  setPromptBody: (body: string) => void;
  setIncludeTitles: (value: boolean) => void;
  setFormat: (format: 'plain' | 'markdown') => void;
  reRecognize: (pattern: string) => Promise<void>;
  clearCustomRecognition: () => void;
  copySelected: () => Promise<boolean>;
  copyCurrentChapter: () => Promise<boolean>;
  markAnalyzedSelected: (analyzed: boolean) => void;
  resetProgress: () => void;
}

export interface AiDissect {
  state: AiDissectState;
  actions: AiDissectActions;
  derived: {
    bookHash: string;
    selectedIndices: number[];
    batchWindow: { start: number; end: number; size: number };
    batchRange: string;
    nextBatchRange: string;
    currentChapterIndex: number;
    preview: string;
    stats: CopyStats;
    progressStats: ReturnType<typeof computeProgressStats>;
  };
}

const toast = (message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') =>
  eventDispatcher.dispatch('toast', { message, type, timeout: type === 'error' ? 4000 : 2200 });

const toBlocks = (chapters: ChapterEntry[], indices: number[]): ChapterBlock[] =>
  indices
    .map((index) => chapters[index])
    .filter((chapter): chapter is ChapterEntry => !!chapter)
    .map((chapter) => ({ title: chapter.title, content: chapter.content }));

export const useAiDissect = (bookKey: string | null): AiDissect => {
  const bookData = useBookData(bookKey ?? '');
  const bookDoc = bookData?.bookDoc;
  const book = bookData?.book;
  const currentProgress = useBookProgress(bookKey ?? null);
  const bookHash = (bookKey ?? '').split('-')[0] ?? '';
  const rawTitle = book?.title ?? bookDoc?.metadata?.title;
  const bookName = typeof rawTitle === 'string' ? rawTitle : '';

  const [chapters, setChapters] = useState<ChapterEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [rangeInput, setRangeInput] = useState('');
  const [batchSize, setBatchSize] = useState(DEFAULT_BATCH_SIZE);
  const [batchStart, setBatchStart] = useState(0);
  const [includePrompt, setIncludePrompt] = useState(false);
  const [promptId, setPromptId] = useState('');
  const [promptBody, setPromptBody] = useState('');
  const [includeTitles, setIncludeTitles] = useState(true);
  const [format, setFormat] = useState<'plain' | 'markdown'>('plain');
  const [customMode, setCustomMode] = useState(false);
  const [customPattern, setCustomPattern] = useState('');
  const [fullText, setFullText] = useState<string | null>(null);
  const [progress, setProgress] = useState<DissectProgressData>(() =>
    loadProgress(progressStorage),
  );

  // --- chapter extraction (once per book) ---
  useEffect(() => {
    if (!bookDoc || !bookHash) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setWarnings([]);
    setCustomMode(false);
    setCustomPattern('');
    setFullText(null);
    setSelected([]);
    setBatchStart(0);
    void extractBookChapters(bookDoc)
      .then((result) => {
        if (cancelled) return;
        setChapters(
          result.chapters.map((chapter) => ({
            title: chapter.title,
            content: chapter.content,
            href: chapter.href,
          })),
        );
        setWarnings(result.warnings.map((warning) => warning.message));
        if (result.chapters.length === 0 && result.warnings.length > 0) {
          setError(result.warnings[0]!.message);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bookDoc, bookHash]);

  // --- restore per-book settings from progress ---
  useEffect(() => {
    if (!bookHash) return;
    const saved = getBookProgress(progress, bookHash);
    if (saved.batchSize) setBatchSize(saved.batchSize);
    if (saved.nextBatchStart !== undefined) setBatchStart(saved.nextBatchStart);
  }, [bookHash]); // eslint-disable-line react-hooks/exhaustive-deps

  const mutateProgress = useCallback((fn: (data: DissectProgressData) => DissectProgressData) => {
    setProgress((current) => {
      const next = fn(current);
      saveProgress(progressStorage, next);
      return next;
    });
  }, []);

  const saveBatchSettings = useCallback(
    (size: number, start: number, lastRange?: string) => {
      if (!bookHash) return;
      mutateProgress((current) =>
        upsertBookProgress(current, bookHash, {
          batchSize: size,
          nextBatchStart: start,
          lastRange,
        }),
      );
    },
    [bookHash, mutateProgress],
  );

  const activeChapters = chapters;

  const sectionIndexOfChapter = useCallback(
    (href: string | undefined): number => {
      if (!href || !bookDoc) return -1;
      try {
        const [sectionId] = bookDoc.splitTOCHref(href) ?? [];
        if (!sectionId) return -1;
        return (bookDoc.sections ?? []).findIndex((section) => section.id === sectionId);
      } catch {
        return -1;
      }
    },
    [bookDoc],
  );

  const currentChapterIndex = useMemo(() => {
    if (!currentProgress?.sectionHref) return -1;
    const currentSectionId = (() => {
      try {
        return String((bookDoc?.splitTOCHref(currentProgress.sectionHref) ?? [])[0] ?? '');
      } catch {
        return '';
      }
    })();
    // Exact href match first (covers per-fragment TOC entries).
    const exact = chapters.findIndex((chapter) => chapter.href === currentProgress.sectionHref);
    if (exact >= 0) return exact;
    // Otherwise the first chapter in the current section.
    for (let i = 0; i < chapters.length; i += 1) {
      const sectionId = (() => {
        try {
          return String((bookDoc?.splitTOCHref(chapters[i]!.href ?? '') ?? [])[0] ?? '');
        } catch {
          return '';
        }
      })();
      if (sectionId && sectionId === currentSectionId) return i;
    }
    // Last resort: the chapter whose section is closest before the current one.
    const currentIndex = sectionIndexOfChapter(currentProgress.sectionHref);
    let best = -1;
    let bestIndex = -1;
    chapters.forEach((chapter, index) => {
      const sectionIndex = sectionIndexOfChapter(chapter.href);
      if (
        sectionIndex >= 0 &&
        sectionIndex <= Math.max(0, currentIndex) &&
        sectionIndex > bestIndex
      ) {
        best = index;
        bestIndex = sectionIndex;
      }
    });
    return best;
  }, [bookDoc, chapters, currentProgress?.sectionHref, sectionIndexOfChapter]);

  const batchWindow = useMemo(
    () =>
      computeBatchWindow({
        currentStart: batchStart,
        batchSize,
        totalCount: activeChapters.length,
      }),
    [batchStart, batchSize, activeChapters.length],
  );
  const batchRange = useMemo(() => batchDisplayRange(batchWindow), [batchWindow]);
  const nextBatchRange = useMemo(
    () =>
      batchDisplayRange(
        nextBatch({ currentStart: batchStart, batchSize, totalCount: activeChapters.length }),
      ),
    [batchStart, batchSize, activeChapters.length],
  );

  const selectedIndices = selected.filter((i) => i >= 0 && i < activeChapters.length);

  const preview = useMemo(() => {
    const blocks = toBlocks(activeChapters, selectedIndices);
    return assembleCopyText({
      prompt: includePrompt ? promptBody : undefined,
      chapters: blocks,
      bookName,
      chapterRange: formatChapterRange(selectedIndices.map((i) => i + 1)),
      includeTitles,
      format,
    });
  }, [activeChapters, selectedIndices, includePrompt, promptBody, bookName, includeTitles, format]);

  const stats = useMemo(
    () =>
      computeCopyStats(
        toBlocks(activeChapters, selectedIndices).map((block) => block.content),
        includePrompt ? promptBody : '',
        preview,
      ),
    [activeChapters, selectedIndices, includePrompt, promptBody, preview],
  );

  const progressStats = useMemo(
    () => computeProgressStats(progress, bookHash, activeChapters.length),
    [progress, bookHash, activeChapters.length],
  );

  // --- selection actions ---
  const selectOnly = useCallback((indices: number[]) => {
    const unique = [...new Set(indices)].sort((a, b) => a - b);
    setSelected(unique);
  }, []);

  const toggleChapter = useCallback((index: number, additive: boolean) => {
    setSelected((current) => {
      if (additive) {
        return current.includes(index)
          ? current.filter((i) => i !== index)
          : [...current, index].sort((a, b) => a - b);
      }
      return current.includes(index) && current.length === 1 ? [] : [index];
    });
  }, []);

  const selectAll = useCallback(() => {
    setSelected(activeChapters.map((_, index) => index));
  }, [activeChapters]);

  const clearSelection = useCallback(() => setSelected([]), []);

  const invertSelection = useCallback(() => {
    setSelected(activeChapters.map((_, index) => index).filter((i) => !selected.includes(i)));
  }, [activeChapters, selected]);

  const applyRange = useCallback(() => {
    const result = parseChapterRange(rangeInput, activeChapters.length);
    if (result.error) {
      toast(result.error, 'warning');
      return;
    }
    selectOnly(result.indices);
    toast(`已选择 ${result.numbers.length} 章：${formatChapterRange(result.numbers)}`, 'success');
  }, [rangeInput, activeChapters.length, selectOnly]);

  // --- batch actions ---
  const goPrevBatch = useCallback(() => {
    const window = previousBatch({
      currentStart: batchStart,
      batchSize,
      totalCount: activeChapters.length,
    });
    setBatchStart(window.start);
    saveBatchSettings(batchSize, window.start);
  }, [batchStart, batchSize, activeChapters.length, saveBatchSettings]);

  const goNextBatch = useCallback(() => {
    const window = nextBatch({
      currentStart: batchStart,
      batchSize,
      totalCount: activeChapters.length,
    });
    setBatchStart(window.start);
    saveBatchSettings(batchSize, window.start);
  }, [batchStart, batchSize, activeChapters.length, saveBatchSettings]);

  const doCopy = useCallback(
    async (indices: number[], rangeLabel: string): Promise<boolean> => {
      if (indices.length === 0) {
        toast('没有选中任何章节', 'warning');
        return false;
      }
      const blocks = toBlocks(activeChapters, indices);
      const text = assembleCopyText({
        prompt: includePrompt ? promptBody : undefined,
        chapters: blocks,
        bookName,
        chapterRange: rangeLabel,
        includeTitles,
        format,
      });
      const ok = await writeTextToClipboard(text);
      if (ok) {
        mutateProgress((current) =>
          upsertBookProgress(markCopied(current, bookHash, indices), bookHash, {
            lastRange: rangeLabel,
          }),
        );
        toast(`已复制 ${indices.length} 章（${rangeLabel}）`, 'success');
      } else {
        toast('复制到剪贴板失败', 'error');
      }
      return ok;
    },
    [
      activeChapters,
      includePrompt,
      promptBody,
      bookName,
      includeTitles,
      format,
      bookHash,
      mutateProgress,
    ],
  );

  const copySelected = useCallback(async () => {
    const rangeLabel = formatChapterRange(selectedIndices.map((i) => i + 1));
    return doCopy(selectedIndices, rangeLabel);
  }, [doCopy, selectedIndices]);

  const copyCurrentChapter = useCallback(async () => {
    const index = currentChapterIndex;
    if (index < 0) {
      toast('无法定位当前章节', 'warning');
      return false;
    }
    return doCopy([index], `${index + 1}`);
  }, [currentChapterIndex, doCopy]);

  const goNextBatchAndCopy = useCallback(async () => {
    const current = batchIndices(batchWindow);
    const ok = await doCopy(current, batchRange);
    if (!ok) return;
    const next = nextBatch({
      currentStart: batchStart,
      batchSize,
      totalCount: activeChapters.length,
    });
    setBatchStart(next.start);
    saveBatchSettings(batchSize, next.start, batchRange);
  }, [
    doCopy,
    batchWindow,
    batchRange,
    batchStart,
    batchSize,
    activeChapters.length,
    saveBatchSettings,
  ]);

  const setBatchSizeAndPersist = useCallback(
    (size: number) => {
      const clamped = Math.max(1, Math.floor(size) || 1);
      setBatchSize(clamped);
      const window = computeBatchWindow({
        currentStart: batchStart,
        batchSize: clamped,
        totalCount: activeChapters.length,
      });
      saveBatchSettings(clamped, window.start);
    },
    [batchStart, activeChapters.length, saveBatchSettings],
  );

  const setBatchStartAndPersist = useCallback(
    (start: number) => {
      setBatchStart(start);
      saveBatchSettings(batchSize, start);
    },
    [batchSize, saveBatchSettings],
  );

  // --- custom chapter re-recognition ---
  const reRecognize = useCallback(
    async (pattern: string) => {
      const validationError = validateCustomChapterRegex(pattern);
      if (validationError) {
        toast(validationError, 'warning');
        return;
      }
      let text = fullText;
      if (text === null) {
        if (!bookDoc) return;
        setLoading(true);
        try {
          const result: BookText = await getFullBookText(bookDoc);
          text = result.fullText;
          setFullText(text);
        } catch (err: unknown) {
          toast(err instanceof Error ? err.message : '读取正文失败', 'error');
          setLoading(false);
          return;
        } finally {
          setLoading(false);
        }
      }
      const result = reSplitChapters(text, pattern);
      if (result.error) {
        toast(result.error, 'warning');
        return;
      }
      const customChapters: CustomChapter[] = result.chapters;
      setChapters(
        customChapters.map((chapter) => ({ title: chapter.title, content: chapter.content })),
      );
      setCustomMode(true);
      setCustomPattern(pattern);
      setSelected([]);
      setBatchStart(0);
      toast(`已按自定义规则识别出 ${customChapters.length} 章`, 'success');
    },
    [fullText, bookDoc],
  );

  const clearCustomRecognition = useCallback(() => {
    if (!bookDoc) return;
    setCustomMode(false);
    setCustomPattern('');
    setSelected([]);
    setBatchStart(0);
    void extractBookChapters(bookDoc).then((result) => {
      setChapters(
        result.chapters.map((chapter) => ({ title: chapter.title, content: chapter.content })),
      );
      setWarnings(result.warnings.map((warning) => warning.message));
    });
  }, [bookDoc]);

  // --- progress marking ---
  const markAnalyzedSelected = useCallback(
    (analyzed: boolean) => {
      if (selectedIndices.length === 0) {
        toast('没有选中任何章节', 'warning');
        return;
      }
      mutateProgress((current) => markAnalyzed(current, bookHash, selectedIndices, analyzed));
      toast(
        analyzed
          ? `已标记 ${selectedIndices.length} 章为已分析`
          : `已取消 ${selectedIndices.length} 章的已分析标记`,
        'success',
      );
    },
    [bookHash, mutateProgress, selectedIndices],
  );

  const resetProgress = useCallback(() => {
    if (!bookHash) return;
    mutateProgress((current) => resetBookProgress(current, bookHash));
    toast('已重置本书拆书进度', 'success');
  }, [bookHash, mutateProgress]);

  return {
    state: {
      chapters: activeChapters,
      loading,
      error,
      warnings,
      selected,
      rangeInput,
      batchSize,
      batchStart,
      includePrompt,
      promptId,
      promptBody,
      includeTitles,
      format,
      customMode,
      customPattern,
      fullText,
      progress,
    },
    actions: {
      setRangeInput,
      applyRange,
      selectOnly,
      toggleChapter,
      selectAll,
      clearSelection,
      invertSelection,
      setBatchSize: setBatchSizeAndPersist,
      setBatchStart: setBatchStartAndPersist,
      goPrevBatch,
      goNextBatch,
      goNextBatchAndCopy,
      setIncludePrompt,
      setPromptId,
      setPromptBody,
      setIncludeTitles,
      setFormat,
      reRecognize,
      clearCustomRecognition,
      copySelected,
      copyCurrentChapter,
      markAnalyzedSelected,
      resetProgress,
    },
    derived: {
      bookHash,
      selectedIndices,
      batchWindow,
      batchRange,
      nextBatchRange,
      currentChapterIndex,
      preview,
      stats,
      progressStats,
    },
  };
};
