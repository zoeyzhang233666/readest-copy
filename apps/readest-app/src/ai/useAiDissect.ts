import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBookData } from '@/store/bookDataStore';
import { getBookProgress as getReaderProgress } from '@/store/readerProgressStore';
import { writeTextToClipboard } from '@/utils/clipboard';
import { eventDispatcher } from '@/utils/event';
import {
  createChapterIndex,
  resolveCurrentChapter,
  type ChapterIndexEntry,
} from './chapterExtract';
import { usePromptLibrary } from './usePromptLibrary';
import { getFullBookText } from './bookAdapter';
import { type reSplitChapters, validateCustomChapterRegex } from './customToc';
import { formatChapterRange, parseChapterRange } from './chapterRange';
import { assembleCopyText, type ChapterBlock } from './promptTemplate';
import { computeCopyStats } from './stats';
import {
  computeProgressStats,
  getBookProgress,
  loadProgress,
  markAnalyzed,
  markCopied,
  resetBookProgress,
  saveProgress,
  upsertBookProgress,
} from './progress';
import { progressStorage } from './storage';

const DEFAULT_BATCH_SIZE = 10;
const PREF_KEY = 'readest-copy:copy-preferences:v1';
const toast = (message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') =>
  eventDispatcher.dispatch('toast', { message, type, timeout: type === 'error' ? 4000 : 2200 });

const readPreferences = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}');
    return {
      includePrompt: parsed.includePrompt === true,
      promptId: typeof parsed.promptId === 'string' ? parsed.promptId : '',
      includeTitles: parsed.includeTitles !== false,
      format: parsed.format === 'markdown' ? ('markdown' as const) : ('plain' as const),
    };
  } catch {
    return { includePrompt: false, promptId: '', includeTitles: true, format: 'plain' as const };
  }
};

const rangeLabel = (indices: number[]) => formatChapterRange(indices.map((i) => i + 1));
const windowIndices = (start: number, size: number, total: number) =>
  Array.from({ length: Math.max(0, Math.min(size, total - start)) }, (_, i) => start + i);

export const useAiDissect = (bookKey: string | null, panelOpen = false) => {
  const bookData = useBookData(bookKey ?? '');
  const bookDoc = bookData?.bookDoc;
  const originalHash = (bookKey ?? '').split('-')[0] ?? '';
  const rawTitle = bookData?.book?.title ?? bookDoc?.metadata?.title;
  const bookName = typeof rawTitle === 'string' ? rawTitle : '';

  const [original, setOriginal] = useState<ChapterIndexEntry[]>([]);
  const [custom, setCustom] = useState<ChapterIndexEntry[] | null>(null);
  const [customPattern, setCustomPattern] = useState('');
  const chapters = custom ?? original;
  const customMode = custom !== null;
  // The same chapter numbers under different recognition rules are not the same chapters.
  const bookHash = customMode
    ? `${originalHash}:custom:${customPattern}`
    : `${originalHash}:toc-v2`;
  const [indexLoading, setLoading] = useState(true);
  const [loadedDoc, setLoadedDoc] = useState<typeof bookDoc>();
  const loading = indexLoading || loadedDoc !== bookDoc;
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [rangeInput, setRangeInput] = useState('');
  const [rangeError, setRangeError] = useState('');
  const [batchSize, setBatchSize] = useState(DEFAULT_BATCH_SIZE);
  const [batchStart, setBatchStart] = useState(0);
  const initial = useMemo(readPreferences, []);
  const [includePrompt, setIncludePrompt] = useState(initial.includePrompt);
  const [promptId, setPromptId] = useState(initial.promptId);
  const promptLibrary = usePromptLibrary();
  const currentPrompt =
    promptLibrary.items.find((item) => item.id === promptId) ??
    promptLibrary.defaultPrompt ??
    promptLibrary.items[0];
  const promptBody = currentPrompt?.content ?? '';
  const [includeTitles, setIncludeTitles] = useState(initial.includeTitles);
  const [format, setFormat] = useState<'plain' | 'markdown'>(initial.format);
  const [progress, setProgress] = useState(() => loadProgress(progressStorage));
  const [blocks, setBlocks] = useState<ChapterBlock[]>([]);
  const [previewEnabled, setPreviewEnabled] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [copying, setCopying] = useState(false);
  const copyLock = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    try {
      localStorage.setItem(
        PREF_KEY,
        JSON.stringify({ includePrompt, promptId, includeTitles, format }),
      );
    } catch {
      /* preferences unavailable; keep the current session usable */
    }
  }, [includePrompt, promptId, includeTitles, format]);

  useEffect(() => {
    const version = ++generation.current;
    setLoading(true);
    setLoadedDoc(undefined);
    setOriginal([]);
    setCustom(null);
    setCustomPattern('');
    setError(null);
    setWarnings([]);
    setSelected([]);
    if (!bookDoc) {
      setLoading(false);
      setError('书籍尚未加载，请稍后重试');
      return;
    }
    void createChapterIndex(bookDoc)
      .then((index) => {
        if (generation.current !== version) return;
        setOriginal(index.chapters);
        setLoadedDoc(bookDoc);
        setWarnings(index.warnings.map((w) => w.message));
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (generation.current !== version) return;
        setError(String(err));
        setLoadedDoc(bookDoc);
        setLoading(false);
      });
    return () => {
      generation.current++;
    };
  }, [bookDoc, originalHash]);

  const mutateProgress = useCallback(
    (fn: (data: ReturnType<typeof loadProgress>) => ReturnType<typeof loadProgress>) => {
      const next = fn(loadProgress(progressStorage));
      saveProgress(progressStorage, next);
      setProgress(next);
    },
    [],
  );

  const selectOnly = useCallback(
    (indices: number[]) => {
      const sorted = [...new Set(indices)]
        .filter((i) => i >= 0 && i < chapters.length)
        .sort((a, b) => a - b);
      setSelected(sorted);
      setRangeInput(rangeLabel(sorted));
      setRangeError('');
      if (sorted.length) setBatchStart(sorted[0]!);
    },
    [chapters.length],
  );

  useEffect(() => {
    const saved = getBookProgress(loadProgress(progressStorage), bookHash);
    const size = saved.batchSize ?? DEFAULT_BATCH_SIZE;
    const start = Math.min(saved.nextBatchStart ?? 0, chapters.length);
    setBatchSize(size);
    setBatchStart(start);
    // The first click must never accidentally copy the saved ten-chapter batch.
    setSelected([]);
    setRangeInput('');
    setRangeError('');
  }, [chapters, bookHash]);

  const saveBatchSettings = useCallback(
    (size: number, start: number) => {
      mutateProgress((current) =>
        upsertBookProgress(current, bookHash, { batchSize: size, nextBatchStart: start }),
      );
    },
    [bookHash, mutateProgress],
  );

  const selectedIndices = useMemo(
    () => selected.filter((i) => i >= 0 && i < chapters.length),
    [selected, chapters.length],
  );

  const readBlocks = useCallback(
    async (indices: number[], cancelled: () => boolean = () => false) => {
      const result: ChapterBlock[] = [];
      for (const index of indices) {
        if (cancelled()) throw new Error('提取已取消');
        const chapter = chapters[index];
        if (!chapter) throw new Error('所选章节已改变，请重新选择');
        result.push({ title: chapter.title, content: await chapter.read() });
      }
      return result;
    },
    [chapters],
  );

  useEffect(() => {
    if (!panelOpen) setPreviewEnabled(false);
  }, [panelOpen]);

  useEffect(() => {
    let cancelled = false;
    setBlocks([]);
    setPreviewError('');
    setPreviewLoading(panelOpen && previewEnabled && selectedIndices.length > 0);
    if (panelOpen && previewEnabled && selectedIndices.length) {
      // Defer while the range field is being typed; copy always reads the
      // exact current selection independently of the preview.
      const timer = window.setTimeout(() => {
        void readBlocks(selectedIndices, () => cancelled)
          .then((value) => {
            if (!cancelled) setBlocks(value);
          })
          .catch((err: unknown) => {
            if (!cancelled) setPreviewError(String(err));
          })
          .finally(() => {
            if (!cancelled) setPreviewLoading(false);
          });
      }, 140);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }
    return () => {
      cancelled = true;
    };
  }, [readBlocks, selectedIndices, panelOpen, previewEnabled]);

  const assemble = useCallback(
    (items: ChapterBlock[], indices: number[]) =>
      assembleCopyText({
        prompt: includePrompt ? promptBody : undefined,
        chapters: items,
        bookName,
        chapterRange: rangeLabel(indices),
        includeTitles,
        format,
      }),
    [includePrompt, promptBody, bookName, includeTitles, format],
  );

  const fullPreview = useMemo(
    () => (blocks.length ? assemble(blocks, selectedIndices) : ''),
    [blocks, assemble, selectedIndices],
  );
  const preview =
    fullPreview.length > 12000
      ? fullPreview.slice(0, 12000) + '\n\n…（仅预览前 12,000 字，复制仍为完整正文）'
      : fullPreview;
  const stats = useMemo(
    () =>
      computeCopyStats(
        blocks.map((block) => block.content),
        includePrompt ? promptBody : '',
        fullPreview,
      ),
    [blocks, includePrompt, promptBody, fullPreview],
  );
  const progressStats = useMemo(
    () => computeProgressStats(progress, bookHash, chapters.length),
    [progress, bookHash, chapters.length],
  );

  const updateRange = useCallback(
    (value: string) => {
      setRangeInput(value);
      if (!value.trim()) {
        setRangeError('');
        setSelected([]);
        return;
      }
      const result = parseChapterRange(value, chapters.length);
      setRangeError(result.error ?? '');
      setSelected(result.indices);
      if (result.indices.length) setBatchStart(result.indices[0]!);
    },
    [chapters.length],
  );

  const applyRange = useCallback(() => {
    const result = parseChapterRange(rangeInput, chapters.length);
    if (result.error) {
      toast(result.error, 'warning');
      return;
    }
    selectOnly(result.indices);
  }, [rangeInput, chapters.length, selectOnly]);

  const nextStart = selectedIndices.length
    ? selectedIndices[selectedIndices.length - 1]! + 1
    : batchStart;
  const chooseBatch = useCallback(
    (start: number, size = batchSize) => {
      const clamped = Math.max(0, Math.min(start, chapters.length));
      setBatchStart(clamped);
      selectOnly(windowIndices(clamped, size, chapters.length));
      saveBatchSettings(size, clamped);
    },
    [batchSize, chapters.length, selectOnly, saveBatchSettings],
  );

  const doCopy = useCallback(
    async (indices: number[]) => {
      if (copyLock.current) return false;
      if (loading || error || !indices.length) {
        toast('请先选择可复制的章节', 'warning');
        return false;
      }
      if (includePrompt && !promptBody.trim()) {
        toast('请选择提示词，或关闭添加提示词', 'warning');
        return false;
      }
      copyLock.current = true;
      setCopying(true);
      const version = generation.current;
      try {
        const items = await readBlocks(indices, () => version !== generation.current);
        if (version !== generation.current) return false;
        if (!items.some((item) => item.content.trim()) && !includeTitles)
          throw new Error('所选章节没有可复制的正文');
        const text = assemble(items, indices);
        if (!text.trim()) throw new Error('所选章节没有可复制的正文');
        const ok = await writeTextToClipboard(text);
        if (!ok) throw new Error('写入剪贴板失败');
        if (version !== generation.current) return false;
        mutateProgress((current) =>
          upsertBookProgress(markCopied(current, bookHash, indices), bookHash, {
            lastRange: rangeLabel(indices),
          }),
        );
        toast(`已复制 ${indices.length} 章（${rangeLabel(indices)}）`, 'success');
        return true;
      } catch (err) {
        toast(`复制失败：${String(err)}`, 'error');
        return false;
      } finally {
        copyLock.current = false;
        setCopying(false);
      }
    },
    [
      loading,
      error,
      includePrompt,
      promptBody,
      includeTitles,
      readBlocks,
      assemble,
      mutateProgress,
      bookHash,
    ],
  );

  const copySelected = () => doCopy(selectedIndices);
  const goNextBatchAndCopy = async () => {
    if (await doCopy(selectedIndices)) {
      chooseBatch(nextStart);
      if (nextStart >= chapters.length) toast('已到达全书末尾', 'success');
    }
  };

  const copyCurrentChapter = async () => {
    if (loading || !bookDoc) {
      toast('正在加载章节，请稍候', 'info');
      return false;
    }
    if (customMode) {
      toast('自定义识别的章节请在列表中复制，或恢复原目录后复制当前章', 'warning');
      return false;
    }
    // Read at click time, not from a stale page preview or a batch selection.
    const index = resolveCurrentChapter(chapters, bookDoc, getReaderProgress(bookKey));
    if (index >= 0) return doCopy([index]);
    toast('当前页无法唯一确定章节，请在章节列表中复制', 'warning');
    return false;
  };

  const reRecognize = async (pattern: string) => {
    const validation = validateCustomChapterRegex(pattern);
    if (validation) {
      toast(validation, 'warning');
      return;
    }
    if (!bookDoc || copying) return;
    const version = ++generation.current;
    setLoading(true);
    try {
      const { fullText } = await getFullBookText(bookDoc);
      // Use a dedicated worker for user regex so a pathological pattern can
      // time out without freezing the reader. The same pure parser is tested.
      const result = await new Promise<ReturnType<typeof reSplitChapters>>((resolve, reject) => {
        const worker = new Worker(new URL('./customToc.worker.ts', import.meta.url), {
          type: 'module',
        });
        const timeout = window.setTimeout(() => {
          worker.terminate();
          reject(new Error('识别超时，请简化正则'));
        }, 10000);
        worker.onmessage = (event) => {
          window.clearTimeout(timeout);
          worker.terminate();
          resolve(event.data);
        };
        worker.onerror = () => {
          window.clearTimeout(timeout);
          worker.terminate();
          reject(new Error('章节识别失败'));
        };
        worker.postMessage({ fullText, pattern });
      });
      if (generation.current !== version) return;
      if (result.error) {
        toast(result.error, 'warning');
        return;
      }
      setCustom(
        result.chapters.map((chapter) => ({
          title: chapter.title,
          read: async () => chapter.content,
        })),
      );
      setCustomPattern(pattern);
      toast(`已识别 ${result.chapters.length} 章`, 'success');
    } catch (err) {
      toast(String(err), 'error');
    } finally {
      if (generation.current === version) setLoading(false);
    }
  };

  return {
    promptLibrary,
    currentPrompt,
    state: {
      chapters,
      loading,
      error,
      warnings,
      selected,
      rangeInput,
      rangeError,
      batchSize,
      batchStart,
      includePrompt,
      promptId,
      promptBody,
      includeTitles,
      format,
      customMode,
      customPattern,
      progress,
      copying,
      previewError,
      previewLoading,
      previewEnabled,
    },
    actions: {
      setRangeInput: updateRange,
      applyRange,
      selectOnly,
      toggleChapter: (index: number, additive: boolean) =>
        selectOnly(
          additive
            ? selected.includes(index)
              ? selected.filter((i) => i !== index)
              : [...selected, index]
            : [index],
        ),
      selectAll: () => selectOnly(chapters.map((_, i) => i)),
      clearSelection: () => selectOnly([]),
      invertSelection: () =>
        selectOnly(chapters.map((_, i) => i).filter((i) => !selected.includes(i))),
      setBatchSize: (size: number) => {
        const safe = Math.max(1, Math.min(chapters.length || 1, Math.floor(size) || 1));
        setBatchSize(safe);
        chooseBatch(batchStart, safe);
      },
      goPrevBatch: () => chooseBatch(Math.max(0, batchStart - batchSize)),
      goNextBatch: () => chooseBatch(nextStart),
      goNextBatchAndCopy,
      setIncludePrompt,
      setPromptId,
      setPreviewEnabled,
      setIncludeTitles,
      setFormat,
      reRecognize,
      clearCustomRecognition: () => {
        setCustom(null);
        setCustomPattern('');
      },
      copySelected,
      copyCurrentChapter,
      copyChapter: (index: number) => doCopy([index]),
      markAnalyzedSelected: (analyzed: boolean) => {
        if (selectedIndices.length)
          mutateProgress((current) => markAnalyzed(current, bookHash, selectedIndices, analyzed));
      },
      resetProgress: () => {
        mutateProgress((current) => resetBookProgress(current, bookHash));
        setBatchStart(0);
        selectOnly(windowIndices(0, batchSize, chapters.length));
      },
    },
    derived: {
      bookHash,
      selectedIndices,
      batchRange: rangeLabel(selectedIndices),
      nextBatchRange: rangeLabel(windowIndices(nextStart, batchSize, chapters.length)),
      preview,
      stats,
      progressStats,
    },
  };
};
