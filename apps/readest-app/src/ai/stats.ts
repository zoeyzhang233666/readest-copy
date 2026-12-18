/**
 * Copy statistics: character/word counts and a rough token estimate.
 *
 * Token counts are explicitly estimates — the exact figure depends on the
 * target model's tokenizer. We use two cheap heuristics:
 *   - CJK-dominant text: ~1 token per 1.6 characters (Chinese models).
 *   - Otherwise: ~1 token per 4 characters (English words ≈ 4 chars).
 * The result is labeled 估算值 in the UI.
 */

const CJK_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/gu;

export interface TextStats {
  /** Number of characters, excluding whitespace. */
  chars: number;
  /** CJK characters only. */
  cjkChars: number;
  /** Rough token estimate (never an exact value). */
  tokens: number;
}

export const countChars = (text: string): number => (text ?? '').replace(/\s/gu, '').length;

export const countCjkChars = (text: string): number => {
  const matches = (text ?? '').match(CJK_RE);
  return matches ? matches.length : 0;
};

/** Estimate token count for a piece of text. */
export const estimateTokens = (text: string): number => {
  const value = text ?? '';
  const chars = countChars(value);
  if (chars === 0) return 0;
  const cjk = countCjkChars(value);
  if (cjk / chars >= 0.5) return Math.ceil(chars / 1.6);
  return Math.ceil(chars / 4);
};

export const computeTextStats = (text: string): TextStats => {
  const chars = countChars(text);
  const cjkChars = countCjkChars(text);
  const tokens = estimateTokens(text);
  return { chars, cjkChars, tokens };
};

export interface CopyStats {
  chapterCount: number;
  /** Total characters of chapter bodies (titles included). */
  contentChars: number;
  /** Characters of the prompt body alone. */
  promptChars: number;
  /** Characters of the final assembled copy text. */
  totalChars: number;
  /** Estimated tokens of the final assembled copy text. */
  estimatedTokens: number;
}

export const computeCopyStats = (
  chapterBodies: string[],
  prompt: string,
  finalText: string,
): CopyStats => {
  const contentChars = chapterBodies.reduce((sum, body) => sum + countChars(body), 0);
  const promptChars = countChars(prompt);
  const totalChars = countChars(finalText);
  return {
    chapterCount: chapterBodies.length,
    contentChars,
    promptChars,
    totalChars,
    estimatedTokens: estimateTokens(finalText),
  };
};
