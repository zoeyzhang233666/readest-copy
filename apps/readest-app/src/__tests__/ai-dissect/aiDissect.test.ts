import { describe, expect, it } from 'vitest';
import { formatChapterRange, parseChapterRange } from '@/ai/chapterRange';
import {
  batchDisplayRange,
  batchIndices,
  computeBatchWindow,
  nextBatch,
  previousBatch,
} from '@/ai/batch';
import { assembleCopyText, renderPromptTemplate } from '@/ai/promptTemplate';
import { computeTextStats, estimateTokens } from '@/ai/stats';
import { reSplitChapters } from '@/ai/customToc';
import {
  addPrompt,
  deletePrompt,
  duplicatePrompt,
  emptyLibrary,
  exportPromptLibrary,
  getCategories,
  importPromptLibrary,
  loadPromptLibrary,
  savePromptLibrary,
  setDefaultPrompt,
  sortPromptItems,
  toggleFavorite,
  updatePrompt,
  validatePromptDraft,
  type KeyValueStorage,
} from '@/ai/promptLibrary';
import {
  computeProgressStats,
  getBookProgress,
  loadProgress,
  markAnalyzed,
  markCopied,
  resetBookProgress,
  saveProgress,
  upsertBookProgress,
  type KeyValueStorage as ProgressStorage,
} from '@/ai/progress';

const memoryStorage = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

describe('chapterRange', () => {
  it('parses singles, ranges, lists and mixed input', () => {
    expect(parseChapterRange('1', 10).numbers).toEqual([1]);
    expect(parseChapterRange('1-10', 20).numbers).toHaveLength(10);
    expect(parseChapterRange('1,3,5', 10).numbers).toEqual([1, 3, 5]);
    expect(parseChapterRange('1,3,5-10', 20).numbers).toEqual([1, 3, 5, 6, 7, 8, 9, 10]);
    expect(parseChapterRange('10-20,25-30', 50).numbers).toEqual([
      10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25, 26, 27, 28, 29, 30,
    ]);
  });

  it('accepts Chinese commas, spaces and common connectors', () => {
    expect(parseChapterRange('1，3， 5 - 7', 10).numbers).toEqual([1, 3, 5, 6, 7]);
    for (const connector of ['—', '–', '~', '～', '至', '到']) {
      expect(parseChapterRange(`1${connector}3`, 10).numbers).toEqual([1, 2, 3]);
    }
  });

  it('deduplicates and reports invalid input', () => {
    expect(parseChapterRange('1,1,2-5,3', 10).numbers).toEqual([1, 2, 3, 4, 5]);
    expect(parseChapterRange('5-12', 10).error).toMatch(/超出/);
    expect(parseChapterRange('10-5', 20).error).toMatch(/大于/);
    expect(parseChapterRange('abc', 10).error).toBeTruthy();
    expect(parseChapterRange('', 10).error).toBeTruthy();
  });

  it('formats ranges back into a compact string', () => {
    expect(formatChapterRange([1, 2, 3, 5, 7, 8])).toBe('1-3, 5, 7-8');
  });
});

describe('batch', () => {
  it('computes windows, including a short final batch', () => {
    expect(computeBatchWindow({ currentStart: 0, batchSize: 5, totalCount: 23 })).toEqual({
      start: 0,
      end: 5,
      size: 5,
    });
    expect(computeBatchWindow({ currentStart: 20, batchSize: 5, totalCount: 23 })).toEqual({
      start: 20,
      end: 23,
      size: 3,
    });
  });

  it('advances and rewinds', () => {
    expect(nextBatch({ currentStart: 0, batchSize: 5, totalCount: 23 }).start).toBe(5);
    expect(previousBatch({ currentStart: 5, batchSize: 5, totalCount: 23 }).start).toBe(0);
    expect(nextBatch({ currentStart: 20, batchSize: 5, totalCount: 23 }).start).toBe(20);
  });

  it('enumerates and formats', () => {
    expect(batchIndices({ start: 2, end: 5, size: 3 })).toEqual([2, 3, 4]);
    expect(batchDisplayRange({ start: 10, end: 20, size: 10 })).toBe('11-20');
  });
});

describe('promptTemplate', () => {
  const chapter = (title: string, content: string) => ({ title, content });

  it('renders variables and substitutes {{content}} in place', () => {
    const text = assembleCopyText({
      prompt: '请分析：\n{{content}}',
      chapters: [chapter('第一章', '正文一')],
    });
    expect(text).toContain('请分析');
    expect(text).toContain('正文一');
    expect(text).not.toContain('{{content}}');
  });

  it('appends chapters once when no {{content}} placeholder exists', () => {
    const text = assembleCopyText({
      prompt: '请拆解这本书的大纲',
      chapters: [chapter('第一章', '正文一'), chapter('第二章', '正文二')],
    });
    expect(text).toBe('请拆解这本书的大纲\n\n【第一章】\n正文一\n\n【第二章】\n正文二');
  });

  it('supports markdown and bare content', () => {
    expect(assembleCopyText({ format: 'markdown', chapters: [chapter('第一章', '正文一')] })).toBe(
      '# 第一章\n\n正文一',
    );
    expect(
      assembleCopyText({ includeTitles: false, chapters: [chapter('第一章', '正文一')] }),
    ).toBe('正文一');
  });

  it('renders template variables', () => {
    expect(
      renderPromptTemplate('{{book_name}} {{chapter_range}} {{chapter_count}}', {
        book_name: '书',
        chapter_range: '1-2',
        chapter_count: 2,
        content: '',
      }),
    ).toBe('书 1-2 2');
  });
});

describe('stats', () => {
  it('estimates tokens for CJK and English text', () => {
    const cjk = estimateTokens('汉'.repeat(160));
    expect(cjk).toBeGreaterThanOrEqual(95);
    expect(cjk).toBeLessThanOrEqual(105);
    expect(estimateTokens('a'.repeat(400))).toBe(100);
    expect(computeTextStats('你好，world').chars).toBe(8);
  });
});

describe('customToc', () => {
  it('splits text by a user regex and keeps leading text as 前言', () => {
    const result = reSplitChapters('简介。\n第一章 开始\n内容一', '第[一二三四五六七八九十0-9]+章');
    expect(result.chapters.map((c) => c.title)).toEqual(['前言', '第一章']);
    expect(result.chapters[1]!.content).toContain('内容一');
  });

  it('errors when nothing matches', () => {
    expect(reSplitChapters('没有章节', '第[0-9]+章').error).toBeTruthy();
  });
});

describe('promptLibrary', () => {
  const seed = (storage: KeyValueStorage) => {
    let library = emptyLibrary();
    library = addPrompt(library, { name: '网文细纲拆解', category: '网文', content: '拆解细纲' });
    library = addPrompt(library, { name: '人物关系分析', category: '网文', content: '分析人物' });
    library = addPrompt(library, { name: '化工实体抽取', category: '专业书', content: '抽取实体' });
    savePromptLibrary(storage, library);
    return library;
  };

  it('persists and reloads', () => {
    const storage = memoryStorage();
    seed(storage);
    expect(loadPromptLibrary(storage).items).toHaveLength(3);
    storage.setItem('aiDissectPrompts:v1', '{broken');
    expect(loadPromptLibrary(storage).items).toHaveLength(0);
  });

  it('validates, edits, deletes, duplicates, favorites and defaults', () => {
    const storage = memoryStorage();
    let library = seed(storage);
    expect(validatePromptDraft({ name: ' ', category: '', content: 'x' })).toBeTruthy();
    const id = library.items[0]!.id;
    library = updatePrompt(library, id, { name: '新', category: '新', content: '新正文' });
    expect(library.items.find((i) => i.id === id)!.name).toBe('新');
    library = setDefaultPrompt(library, id);
    library = deletePrompt(library, id);
    expect(library.items).toHaveLength(2);
    expect(library.defaultPromptId).toBeUndefined();
    library = duplicatePrompt(library, library.items[0]!.id);
    expect(library.items).toHaveLength(3);
    library = toggleFavorite(library, library.items[2]!.id);
    expect(sortPromptItems(library.items)[0]!.favorite).toBe(true);
    expect(getCategories(library).sort()).toEqual(['专业书', '网文'].sort());
  });

  it('exports and imports', () => {
    const storage = memoryStorage();
    const library = seed(storage);
    const json = exportPromptLibrary(library);
    expect(JSON.parse(json).kind).toBe('prompt-library');
    const merged = importPromptLibrary(library, json, 'merge');
    expect(merged.ok).toBe(true);
    expect(merged.library!.items).toHaveLength(6);
    expect(importPromptLibrary(library, 'bad', 'merge').ok).toBe(false);
  });
});

describe('progress', () => {
  const storage = (): ProgressStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
    };
  };

  it('marks copied/analyzed and persists per book', () => {
    const s = storage();
    let data = loadProgress(s);
    data = markCopied(data, 'hash1', [0, 1]);
    data = markAnalyzed(data, 'hash1', [0], true);
    data = upsertBookProgress(data, 'hash1', { lastRange: '1-2', batchSize: 5, nextBatchStart: 5 });
    data = markCopied(data, 'hash2', [0]);
    saveProgress(s, data);
    const loaded = loadProgress(s);
    expect(getBookProgress(loaded, 'hash1').copied).toEqual([0, 1]);
    expect(getBookProgress(loaded, 'hash2').copied).toEqual([0]);
    data = resetBookProgress(data, 'hash1');
    expect(getBookProgress(data, 'hash1').copied).toEqual([]);
    expect(getBookProgress(data, 'hash2').copied).toEqual([0]);
  });

  it('computes stats and ignores out-of-range indices', () => {
    const s = storage();
    let data = loadProgress(s);
    data = markCopied(data, 'hash1', [0, 1, 2]);
    data = markAnalyzed(data, 'hash1', [0, 1], true);
    data = upsertBookProgress(data, 'hash1', { lastRange: '1-3', batchSize: 5, nextBatchStart: 5 });
    const stats = computeProgressStats(data, 'hash1', 10);
    expect(stats).toMatchObject({ total: 10, copiedCount: 3, analyzedCount: 2, percent: 20 });
    expect(stats.nextRange).toBe('6-10');
    // Indices past the real chapter count are ignored.
    const outOfRange = markCopied(loadProgress(s), 'hash2', [0, 99]);
    expect(computeProgressStats(outOfRange, 'hash2', 5).copiedCount).toBe(1);
  });
});

describe('custom TOC regressions', () => {
  it('does not lose the first chapter when there is no preface', () => {
    const result = reSplitChapters('第一章\n甲\n第二章\n乙\n第三章\n丙', '^第.+章$');
    expect(result.chapters).toEqual([
      { title: '第一章', content: '甲' },
      { title: '第二章', content: '乙' },
      { title: '第三章', content: '丙' },
    ]);
  });
  it('keeps adjacent and final empty chapter headings and rejects zero-length patterns', () => {
    expect(reSplitChapters('第一章\n第二章', '^第.+章$').chapters).toEqual([
      { title: '第一章', content: '' },
      { title: '第二章', content: '' },
    ]);
    expect(reSplitChapters('正文', '^').error).toBeTruthy();
  });
});
