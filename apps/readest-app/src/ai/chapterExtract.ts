/**
 * Chapter text extraction from an opened book document.
 *
 * Reuses the reader's already-computed TOC and section DOM. It does NOT
 * treat one XHTML file as one chapter: chapter boundaries come from the TOC
 * anchors (href fragments), and a chapter whose next TOC entry lives in a
 * later spine item extends across every intervening item. This covers the
 * cases that matter for Chinese EPUBs:
 *   - several chapters inside one XHTML file,
 *   - one chapter spread across several XHTML files,
 *   - TOC links with `#anchor` fragments,
 *   - parent/child TOC entries whose content overlaps.
 */

import { domToPlainText } from './copyFormat';

export interface TocLikeItem {
  label: string;
  href?: string;
  subitems?: TocLikeItem[];
}

export interface SectionLikeItem {
  id: string;
  href?: string;
  createDocument(): Promise<Document>;
}

export interface BookDocLike {
  toc?: TocLikeItem[];
  sections?: SectionLikeItem[];
  /** Split a TOC href into [sectionId, fragmentId]. */
  splitTOCHref(href: string): Array<string | number>;
}

export interface ExtractedChapter {
  title: string;
  content: string;
  /** TOC href this chapter came from, for mapping reading position → chapter. */
  href?: string;
}

export interface ExtractionWarning {
  chapter: number;
  message: string;
}

export interface ExtractionResult {
  chapters: ExtractedChapter[];
  warnings: ExtractionWarning[];
}

interface Anchor {
  label: string;
  href: string;
  sectionId: string;
  fragmentId: string | undefined;
}

const asString = (value: string | number | undefined): string | undefined =>
  value === undefined || value === null ? undefined : String(value);

/** Depth-first flatten of the TOC, keeping only entries that point into a section. */
export const flattenTocForCopy = (toc: TocLikeItem[] | undefined): TocLikeItem[] => {
  const out: TocLikeItem[] = [];
  const walk = (items: TocLikeItem[] | undefined) => {
    if (!items) return;
    for (const item of items) {
      if (item.href) out.push(item);
      if (item.subitems?.length) walk(item.subitems);
    }
  };
  walk(toc);
  return out;
};

const resolveAnchors = (bookDoc: BookDocLike): Anchor[] => {
  const anchors: Anchor[] = [];
  for (const item of flattenTocForCopy(bookDoc.toc)) {
    if (!item.href) continue;
    let sectionId: string | undefined;
    let fragmentId: string | undefined;
    try {
      const parts = bookDoc.splitTOCHref(item.href) ?? [];
      sectionId = asString(parts[0]);
      fragmentId = asString(parts[1]);
    } catch {
      sectionId = undefined;
    }
    if (!sectionId) continue;
    anchors.push({ label: item.label ?? '', href: item.href, sectionId, fragmentId });
  }
  return anchors;
};

export const findElementByIdOrName = (doc: Document, id: string | undefined): Element | null => {
  if (!id) return null;
  const decoded = safeDecodeURI(id);
  return (
    doc.getElementById(id) ??
    doc.getElementById(decoded) ??
    doc.querySelector(`[name="${cssEscape(id)}"]`) ??
    doc.querySelector(`[name="${cssEscape(decoded)}"]`)
  );
};

const safeDecodeURI = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const cssEscape = (value: string): string => {
  try {
    return (
      (globalThis as { CSS?: { escape(value: string): string } }).CSS?.escape(value) ??
      value.replace(/["\\]/gu, '\\$&')
    );
  } catch {
    return value.replace(/["\\]/gu, '\\$&');
  }
};

/**
 * Plain text of one section between two optional boundary elements.
 * `startEl` null means "from the start of the body"; `endEl` null means
 * "to the end of the body".
 */
export const extractSectionRange = (
  doc: Document,
  startEl: Element | null,
  endEl: Element | null,
  skipStartElementText = false,
): string => {
  const body = doc.body ?? doc.documentElement;
  if (!body) return '';

  const range = doc.createRange();
  if (startEl && startEl.parentNode) {
    if (skipStartElementText) {
      range.setStartAfter(startEl);
    } else {
      range.setStartBefore(startEl);
    }
  } else {
    range.setStart(body, 0);
  }
  if (endEl && endEl.parentNode) {
    range.setEndBefore(endEl);
  } else {
    range.setEnd(body, body.childNodes.length);
  }

  try {
    const fragment = range.cloneContents();
    return domToPlainText(fragment, false);
  } catch {
    return range.toString().trim();
  }
};

export const extractChapters = async (bookDoc: BookDocLike): Promise<ExtractionResult> => {
  const anchors = resolveAnchors(bookDoc);
  const sections = bookDoc.sections ?? [];
  const warnings: ExtractionWarning[] = [];

  if (anchors.length === 0) {
    return { chapters: [], warnings: [{ chapter: 0, message: '目录中没有可提取的章节' }] };
  }

  const sectionIndexById = new Map<string, number>();
  sections.forEach((section, index) => sectionIndexById.set(section.id, index));

  const docCache = new Map<string, Promise<Document>>();
  const getDoc = (sectionId: string): Promise<Document> | null => {
    const index = sectionIndexById.get(sectionId);
    if (index === undefined || !sections[index]) return null;
    let promise = docCache.get(sectionId);
    if (!promise) {
      promise = sections[index]!.createDocument().catch((err: unknown) => {
        console.warn(`[ai-dissect] failed to parse section ${sectionId}:`, err);
        return null as unknown as Document;
      });
      docCache.set(sectionId, promise);
    }
    return promise;
  };

  const fullSectionText = async (sectionId: string): Promise<string> => {
    const doc = await getDoc(sectionId);
    if (!doc) return '';
    return extractSectionRange(doc, null, null);
  };

  const chapters: ExtractedChapter[] = [];

  for (let i = 0; i < anchors.length; i += 1) {
    const anchor = anchors[i]!;
    const next = anchors[i + 1];
    const startIndex = sectionIndexById.get(anchor.sectionId);

    if (startIndex === undefined) {
      warnings.push({ chapter: i + 1, message: `章节 "${anchor.label}" 找不到对应的正文文件` });
      continue;
    }

    const doc = await getDoc(anchor.sectionId);
    if (!doc) {
      warnings.push({ chapter: i + 1, message: `章节 "${anchor.label}" 的正文文件无法解析` });
      continue;
    }

    const startEl = findElementByIdOrName(doc, anchor.fragmentId);
    if (anchor.fragmentId && !startEl) {
      warnings.push({
        chapter: i + 1,
        message: `章节 "${anchor.label}" 的锚点未找到，已从文件开头提取`,
      });
    }

    // A chapter heading element repeats the title already shown in the TOC;
    // start after it so the title does not leak into the copied body.
    const startIsHeading = !!startEl && /^H[1-6]$/u.test(startEl.tagName);

    let content: string;
    if (!next) {
      // Last chapter: take the rest of this section and every later section.
      content = extractSectionRange(doc, startEl, null, startIsHeading);
      for (let s = startIndex + 1; s < sections.length; s += 1) {
        const extra = await fullSectionText(sections[s]!.id);
        if (extra) content = joinWithBlankLine(content, extra);
      }
    } else {
      const endIndex = sectionIndexById.get(next.sectionId);
      if (endIndex === undefined || endIndex < startIndex) {
        // Next anchor's section is unknown or before us: fall back to the
        // current section only.
        content = extractSectionRange(doc, startEl, null, startIsHeading);
      } else if (endIndex === startIndex) {
        const endDoc = doc;
        const endEl = findElementByIdOrName(endDoc, next.fragmentId);
        if (next.fragmentId && !endEl) {
          warnings.push({
            chapter: i + 1,
            message: `章节 "${next.label}" 的锚点未找到，${anchor.label} 可能包含下一章的内容`,
          });
        }
        content = extractSectionRange(doc, startEl, endEl, startIsHeading);
      } else {
        // Chapter continues across spine items until the next anchor.
        content = extractSectionRange(doc, startEl, null, startIsHeading);
        for (let s = startIndex + 1; s < endIndex; s += 1) {
          const extra = await fullSectionText(sections[s]!.id);
          if (extra) content = joinWithBlankLine(content, extra);
        }
        const endDoc = await getDoc(next.sectionId);
        if (endDoc) {
          const endEl = findElementByIdOrName(endDoc, next.fragmentId);
          const tail = extractSectionRange(endDoc, null, endEl);
          if (tail) content = joinWithBlankLine(content, tail);
        }
      }
    }

    const trimmed = content.trim();
    // Drop container entries whose range holds only their own heading —
    // a parent TOC item anchored on the same element as its first child.
    if (trimmed && trimmed !== anchor.label.trim()) {
      chapters.push({ title: anchor.label, content: trimmed, href: anchor.href });
    }
  }

  return { chapters, warnings };
};

const joinWithBlankLine = (left: string, right: string): string =>
  left.trim() ? `${left.trim()}\n\n${right.trim()}` : right.trim();
