/**
 * Custom chapter re-recognition from the book's full plain text.
 *
 * The user supplies a regular expression; every match starts a new chapter
 * (the matched text becomes the title). Text before the first match becomes
 * a "前言" chapter so no content is lost. The result is previewed in the UI
 * and feeds the same copy pipeline as the built-in TOC.
 */

export interface CustomChapter {
  title: string;
  content: string;
}

export interface CustomTocResult {
  chapters: CustomChapter[];
  error?: string;
}

const safeEscape = (value: string): string => value.replace(/["\\]/gu, '\\$&');

const makeTitleRegex = (pattern: string): RegExp | null => {
  try {
    return new RegExp(pattern, 'gu');
  } catch (err) {
    return null;
  }
};

export const validateCustomChapterRegex = (pattern: string): string | null => {
  if (!pattern?.trim()) return '请输入章节识别正则表达式';
  const regex = makeTitleRegex(pattern);
  if (!regex) return '正则表达式无效，请检查语法';
  return null;
};

/**
 * Split full book text into chapters by the given regex. Returns null when
 * the pattern is invalid. Chapters are kept in reading order and content is
 * never discarded — leading text becomes "前言".
 */
export const reSplitChapters = (fullText: string, pattern: string): CustomTocResult => {
  const error = validateCustomChapterRegex(pattern);
  if (error) return { chapters: [], error };

  const regex = makeTitleRegex(pattern)!;
  const text = (fullText ?? '').replace(/\r\n?/gu, '\n');
  if (!text.trim()) return { chapters: [], error: '正文为空，无法识别章节' };

  const chapters: CustomChapter[] = [];
  let lastIndex = 0;
  let matchCount = 0;
  let match: RegExpExecArray | null;
  let lastTitle = '';

  const flush = (start: number, end: number, title: string) => {
    const content = text.slice(start, end).trim();
    if (!content && !title.trim()) return;
    chapters.push({ title: title.trim() || `第 ${chapters.length + 1} 节`, content });
  };

  while ((match = regex.exec(text)) !== null) {
    matchCount += 1;
    if (match.index > lastIndex || chapters.length === 0) {
      const title = match[0]?.trim() || '';
      if (chapters.length === 0 && lastIndex === 0) {
        // Leading text before the first heading becomes 前言.
        const head = text.slice(0, match.index).trim();
        if (head) chapters.push({ title: '前言', content: head });
        lastTitle = title;
      } else {
        flush(lastIndex, match.index, lastTitle);
        lastTitle = title;
      }
      lastIndex = match.index + match[0].length;
    }
    // A zero-length match would loop forever; advance one char as a guard.
    if (match[0].length === 0) regex.lastIndex += 1;
  }

  if (matchCount === 0) {
    return { chapters: [], error: '未匹配到任何章节标题，请调整正则表达式' };
  }

  if (lastIndex < text.length || (lastTitle && chapters.length === 0)) {
    flush(lastIndex, text.length, lastTitle || '正文');
  }

  if (chapters.length === 0) {
    return { chapters: [], error: '未匹配到任何章节标题，请调整正则表达式' };
  }
  return { chapters };
};

export { safeEscape };
