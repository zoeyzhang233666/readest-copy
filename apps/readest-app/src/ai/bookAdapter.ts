import type { BookDoc } from '@/libs/document';
import {
  extractChapters,
  extractSectionRange,
  type BookDocLike,
  type ExtractedChapter,
  type ExtractionResult,
} from './chapterExtract';

/**
 * Adapt Readest's BookDoc onto the extraction pipeline's structural types.
 * BookDoc.toc / BookDoc.sections / BookDoc.splitTOCHref already satisfy the
 * structural interfaces used by the extractor, so the adaptation is a typed
 * cast — no data is copied and no new parsing is introduced.
 */
const asBookDocLike = (bookDoc: BookDoc): BookDocLike => bookDoc as unknown as BookDocLike;

/** Extract all copy-able chapters (title + plain-text body) from a BookDoc. */
export const extractBookChapters = async (bookDoc: BookDoc): Promise<ExtractionResult> =>
  extractChapters(asBookDocLike(bookDoc));

export interface BookText {
  /** Plain text of the whole book, sections joined in spine order. */
  fullText: string;
  sections: number;
}

/**
 * Concatenate every section's plain text in spine order. Used by the custom
 * chapter re-recognition feature (a user regex re-splits the whole book).
 * Sections are parsed lazily and cached by the extractor's per-section map;
 * for very large books this is an explicit, user-initiated operation.
 */
export const getFullBookText = async (bookDoc: BookDoc): Promise<BookText> => {
  const sections = bookDoc.sections ?? [];
  const parts: string[] = [];
  for (const section of sections) {
    try {
      const doc = await section.createDocument();
      const text = extractSectionRange(doc, null, null);
      if (text) parts.push(text);
    } catch (err) {
      console.warn('[ai-dissect] failed to read section text:', err);
    }
  }
  return { fullText: parts.join('\n\n'), sections: sections.length };
};

/** Copy-able chapters in reading order, already flattened. */
export const flattenExtractedChapters = (result: ExtractionResult): ExtractedChapter[] =>
  result.chapters;
