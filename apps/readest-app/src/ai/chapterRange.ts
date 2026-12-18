/**
 * Chapter range parsing for the AI 拆书 panel.
 *
 * Accepts user input like:
 *   - "1"            copy the first chapter
 *   - "1-10"         copy chapters 1 through 10
 *   - "1,3,5"        copy the listed chapters
 *   - "1,3,5-10"     mixed
 *   - "10-20,25-30"  multiple ranges
 *
 * Chinese punctuation (，、；), spaces, and the common connectors
 * (- — – ~ ～ 至 到) are all accepted. Chapter numbers are the 1-based
 * positions shown in the UI (a 序章 can be item 1, 第一章 item 2), NOT the
 * numbers embedded in the novel's own chapter titles.
 *
 * The parser is strict on purpose: it never silently drops a token it
 * cannot make sense of. Invalid numbers, reversed ranges and out-of-range
 * chapters produce an `error` so the caller can show it instead of copying
 * the wrong content.
 */

export interface ChapterRangeResult {
  /** 1-based chapter numbers, deduplicated and sorted ascending. */
  numbers: number[];
  /** 0-based indices into the chapter list. */
  indices: number[];
  error?: string;
}

const CONNECTOR_PATTERN = /(?:-|—|–|~|～|至|到)/;

const normalizeInput = (input: string): string =>
  (input ?? '')
    .replace(/[—–~～至到]/gu, '-')
    .replace(/\s*-\s*/gu, '-')
    .replace(/\s*-\s*/gu, '-');

const splitIntoTokens = (input: string): string[] => {
  // , ， 、 ； ; and any run of whitespace all separate tokens.
  return input
    .split(/[,，、；;，\s]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
};

const isPositiveInteger = (value: string): boolean => /^\d+$/u.test(value);

const parseSingle = (token: string): number | null => {
  if (!isPositiveInteger(token)) return null;
  const number = Number.parseInt(token, 10);
  return number > 0 ? number : null;
};

const describeBadToken = (token: string): string => {
  const trimmed = token.trim();
  if (CONNECTOR_PATTERN.test(trimmed)) {
    const parts = trimmed.split(CONNECTOR_PATTERN);
    const [left, right] = parts.map((part) => part.trim());
    if (left && right && isPositiveInteger(left) && isPositiveInteger(right)) {
      const start = Number.parseInt(left, 10);
      const end = Number.parseInt(right, 10);
      if (start > end) {
        return `范围 "${trimmed}" 起始章节 ${start} 大于结束章节 ${end}`;
      }
    }
    return `范围 "${trimmed}" 格式不正确`;
  }
  return `章节号 "${trimmed}" 不是有效的正整数`;
};

/**
 * Parse a chapter range string.
 *
 * @param input      The raw string the user typed.
 * @param totalCount Total number of chapters in the book.
 */
export const parseChapterRange = (input: string, totalCount: number): ChapterRangeResult => {
  if (totalCount <= 0) {
    return { numbers: [], indices: [], error: '本书没有可复制的章节' };
  }

  const tokens = splitIntoTokens(normalizeInput(input ?? ''));
  if (tokens.length === 0) {
    return { numbers: [], indices: [], error: '请输入章节范围，例如 1-10 或 1,3,5' };
  }

  const seen = new Set<number>();
  const errors: string[] = [];

  for (const token of tokens) {
    if (CONNECTOR_PATTERN.test(token)) {
      const parts = token.split(CONNECTOR_PATTERN);
      if (parts.length !== 2) {
        errors.push(describeBadToken(token));
        continue;
      }
      const [leftRaw, rightRaw] = parts.map((part) => part.trim()) as [string, string];
      const start = parseSingle(leftRaw);
      const end = parseSingle(rightRaw);
      if (start === null || end === null) {
        errors.push(describeBadToken(token));
        continue;
      }
      if (start > end) {
        errors.push(`范围 "${token}" 的起始章节 ${start} 大于结束章节 ${end}`);
        continue;
      }
      if (start > totalCount) {
        errors.push(`范围 "${token}" 超出本书章节总数（共 ${totalCount} 章）`);
        continue;
      }
      const clampedEnd = Math.min(end, totalCount);
      if (end > totalCount) {
        errors.push(`范围 "${token}" 的结束章节 ${end} 超出本书章节总数（共 ${totalCount} 章）`);
      }
      for (let n = start; n <= clampedEnd; n += 1) seen.add(n);
    } else {
      const number = parseSingle(token);
      if (number === null) {
        errors.push(describeBadToken(token));
        continue;
      }
      if (number > totalCount) {
        errors.push(`章节 ${number} 超出本书章节总数（共 ${totalCount} 章）`);
        continue;
      }
      seen.add(number);
    }
  }

  if (errors.length > 0) {
    return { numbers: [], indices: [], error: errors.join('；') };
  }

  const numbers = [...seen].sort((a, b) => a - b);
  const indices = numbers.map((n) => n - 1);
  return { numbers, indices };
};

/**
 * Format a sorted list of 1-based chapter numbers back into a compact,
 * human-friendly range string (e.g. "1-10, 12, 15-20"). Used to echo the
 * resolved selection back to the user.
 */
export const formatChapterRange = (numbers: number[]): string => {
  if (numbers.length === 0) return '';
  const sorted = [...numbers].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0]!;
  let end = sorted[0]!;
  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i]!;
    if (current === end + 1) {
      end = current;
    } else {
      parts.push(start === end ? `${start}` : `${start}-${end}`);
      start = current;
      end = current;
    }
  }
  parts.push(start === end ? `${start}` : `${start}-${end}`);
  return parts.join(', ');
};
