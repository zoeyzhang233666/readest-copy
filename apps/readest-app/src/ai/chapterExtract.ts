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
  splitTOCHref(href: string): Array<string | number>;
}

export interface ExtractedChapter {
  title: string;
  content: string;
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
  href?: string;
  section: number;
  fragment?: string;
}
export interface ChapterIndexEntry {
  title: string;
  href?: string;
  startSection?: number;
  startFragment?: string;
  read: () => Promise<string>;
}
export interface ChapterIndex {
  chapters: ChapterIndexEntry[];
  warnings: ExtractionWarning[];
}

export const flattenTocForCopy = (toc: TocLikeItem[] | undefined): TocLikeItem[] => {
  const out: TocLikeItem[] = [];
  const walk = (items: TocLikeItem[] | undefined) => {
    for (const item of items ?? []) {
      if (item.href) out.push(item);
      walk(item.subitems);
    }
  };
  walk(toc);
  return out;
};

const decode = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

export const findElementByIdOrName = (doc: Document, id: string | undefined): Element | null => {
  if (!id) return null;
  return (
    doc.getElementById(id) ??
    doc.getElementById(decode(id)) ??
    Array.from(doc.querySelectorAll('[name]')).find(
      (el) => el.getAttribute('name') === decode(id),
    ) ??
    null
  );
};

/** A half-open DOM range. A missing end means the end of THIS section. */
export const extractSectionRange = (
  doc: Document,
  startEl: Element | null,
  endEl: Element | null,
  skipStartElementText = false,
): string => {
  const body = doc.body ?? doc.documentElement;
  if (!body) throw new Error('正文文件没有可读取的内容');
  const range = doc.createRange();
  if (startEl === body) range.setStart(body, 0);
  else if (startEl && skipStartElementText) range.setStartAfter(startEl);
  else if (startEl) range.setStartBefore(startEl);
  else range.setStart(body, 0);
  if (endEl === body) range.setEnd(body, 0);
  else if (endEl) range.setEndBefore(endEl);
  else range.setEnd(body, body.childNodes.length);
  return domToPlainText(range.cloneContents(), false);
};

/** Build a chapter index without extracting every chapter into memory.
 *  Inspect shared XHTML files only when their anchor ordering is needed.
 *  Missing anchors never silently fall back to an entire file.
 */
export const createChapterIndex = async (bookDoc: BookDocLike): Promise<ChapterIndex> => {
  const sections = bookDoc.sections ?? [];
  const warnings: ExtractionWarning[] = [];
  const sectionMap = new Map(sections.map((section, i) => [String(section.id), i]));
  for (const [i, section] of sections.entries()) if (section.href) sectionMap.set(section.href, i);

  const docCache = new Map<number, Promise<Document>>();
  const getDoc = async (index: number) => {
    let pending = docCache.get(index);
    if (!pending) {
      const section = sections[index];
      if (!section) throw new Error('正文文件不存在');
      pending = section.createDocument();
      docCache.set(index, pending);
      // Bound the DOM cache (including very long novels).
      if (docCache.size > 4) docCache.delete(docCache.keys().next().value!);
    }
    try {
      const doc = await pending;
      if (!doc) throw new Error('空正文文件');
      return doc;
    } catch {
      docCache.delete(index);
      throw new Error(`第 ${index + 1} 个正文文件读取失败`);
    }
  };

  const unique = new Map<string, Anchor>();
  for (const item of flattenTocForCopy(bookDoc.toc)) {
    try {
      const [id, fragment] = bookDoc.splitTOCHref(item.href!) ?? [];
      const section = sectionMap.get(String(id));
      if (section === undefined) throw new Error('unknown section');
      const frag =
        fragment === undefined || fragment === null || fragment === ''
          ? undefined
          : decode(String(fragment));
      // When a parent and child share a boundary, retain the deeper (later) label.
      unique.set(JSON.stringify([section, frag ?? '']), {
        label: item.label || `第 ${section + 1} 节`,
        href: item.href,
        section,
        fragment: frag,
      });
    } catch {
      warnings.push({ chapter: 0, message: `目录链接无法定位：${item.label}` });
    }
  }

  let anchors = [...unique.values()].sort((a, b) => a.section - b.section);
  if (!anchors.length) {
    anchors = sections.map((section, i) => ({
      label: `第 ${i + 1} 节`,
      href: section.href ?? section.id,
      section: i,
    }));
    if (anchors.length)
      warnings.push({ chapter: 0, message: '未找到有效目录，按正文文件分节。可使用自定义识别。' });
  }

  const getAnchor = (doc: Document, anchor: Anchor) => {
    const element = findElementByIdOrName(doc, anchor.fragment);
    if (anchor.fragment && !element)
      throw new Error(`“${anchor.label}”的目录锚点不存在，无法安全确定章节边界`);
    return element;
  };

  let leadingBoundary: Anchor | undefined = anchors[0];

  // Stable reading order within shared spine items. If anchors are invalid,
  // keep the entries in the index so they report an error when selected.
  for (let i = 0; i < anchors.length; ) {
    let end = i + 1;
    while (end < anchors.length && anchors[end]!.section === anchors[i]!.section) end++;
    if (end - i > 1) {
      try {
        const doc = await getDoc(anchors[i]!.section);
        const group = anchors
          .slice(i, end)
          .map((anchor) => ({ anchor, el: getAnchor(doc, anchor) }));
        group.sort((a, b) => {
          if (!a.el) return b.el ? -1 : 0;
          if (!b.el) return 1;
          if (a.el === b.el) return 0;
          return a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1;
        });
        if (i === 0) leadingBoundary = group[0]?.anchor;
        // Remove a heading-only container before its child, not real prose.
        const kept: Anchor[] = [];
        for (let j = 0; j < group.length; j++) {
          const entry = group[j]!;
          const next = group[j + 1];
          if (next) {
            if (entry.el && entry.el === next.el) continue;
            const between = extractSectionRange(doc, entry.el, next.el);
            if (!between.trim() || between.trim() === entry.anchor.label.trim()) continue;
          }
          kept.push(entry.anchor);
        }
        anchors.splice(i, end - i, ...kept);
        end = i + kept.length;
      } catch (err) {
        warnings.push({ chapter: i + 1, message: String(err) });
      }
    }
    i = end;
  }

  if (leadingBoundary && leadingBoundary.section > 0) {
    anchors.unshift({ label: '目录前正文', section: 0 });
  } else if (leadingBoundary?.fragment) {
    try {
      const doc = await getDoc(0);
      const first = getAnchor(doc, leadingBoundary);
      if (extractSectionRange(doc, null, first).trim()) {
        anchors.unshift({ label: '目录前正文', section: 0 });
      }
    } catch {
      /* a missing boundary will report an error on read */
    }
  }

  const readRange = async (anchor: Anchor, next: Anchor | undefined): Promise<string> => {
    const parts: string[] = [];
    const startDoc = await getDoc(anchor.section);
    let start = getAnchor(startDoc, anchor);
    if (!start && anchor.href) {
      // For a file-only TOC entry, avoid duplicating a matching leading heading.
      const firstHeading = startDoc.querySelector('h1,h2,h3,h4,h5,h6');
      if (
        firstHeading?.textContent?.trim() === anchor.label.trim() &&
        !extractSectionRange(startDoc, null, firstHeading).trim()
      )
        start = firstHeading;
    }
    const sameSection = next?.section === anchor.section;
    const end = sameSection ? getAnchor(startDoc, next!) : null;
    // Only remove an actual duplicate heading; never discard a different title
    // or an element wrapping an entire chapter.
    const skip =
      !!start &&
      /^h[1-6]$/i.test(start.tagName) &&
      start.textContent?.trim() === anchor.label.trim();
    if (
      sameSection &&
      start &&
      end &&
      (start === end || !!(start.compareDocumentPosition(end) & 2))
    )
      throw new Error('目录锚点顺序无效，无法安全提取章节');
    if (sameSection && !end) throw new Error(`“${next!.label}”没有可确定的结束边界`);
    parts.push(extractSectionRange(startDoc, start, end, skip));
    if (!sameSection) {
      const endSection = next?.section ?? sections.length;
      for (let s = anchor.section + 1; s < endSection; s++) {
        parts.push(extractSectionRange(await getDoc(s), null, null));
      }
      // Crucial: a next chapter with a file-only href starts at byte zero
      // of that file. Do not append its contents to the current chapter.
      if (next?.fragment) {
        const endDoc = await getDoc(next.section);
        parts.push(extractSectionRange(endDoc, null, getAnchor(endDoc, next)));
      }
    }
    return parts
      .filter((part) => part.trim())
      .join('\n\n')
      .trim();
  };

  // Cache at most 16 recently read chapter strings (and at most ~2M chars).
  const cache = new Map<number, string>();
  let cacheChars = 0;
  const chapters = anchors.map(
    (anchor, i): ChapterIndexEntry => ({
      title: anchor.label,
      href: anchor.href,
      startSection: anchor.section,
      startFragment: anchor.fragment,
      read: async () => {
        const hit = cache.get(i);
        if (hit !== undefined) {
          cache.delete(i);
          cache.set(i, hit);
          return hit;
        }
        const next =
          !anchor.href && anchor.label === '目录前正文' ? leadingBoundary : anchors[i + 1];
        const content = await readRange(anchor, next);
        if (content.length <= 2_000_000 && !cache.has(i)) {
          while (cache.size >= 16 || cacheChars + content.length > 2_000_000) {
            const key = cache.keys().next().value;
            if (key === undefined) break;
            cacheChars -= cache.get(key)!.length;
            cache.delete(key);
          }
          cache.set(i, content);
          cacheChars += content.length;
        }
        return content;
      },
    }),
  );
  return { chapters, warnings };
};

/** Locate the chapter containing the reader's actual spine position. */
export const resolveCurrentChapter = (
  chapters: ChapterIndexEntry[],
  bookDoc: BookDocLike,
  position: { index?: number; sectionHref?: string; range?: Range | null } | null,
): number => {
  if (!position) return chapters.length === 1 ? 0 : -1;
  const { range, sectionHref } = position;
  const sections = bookDoc.sections ?? [];
  let spine = position.index;
  if (spine === undefined || spine < 0 || spine >= sections.length) {
    try {
      const id = String(bookDoc.splitTOCHref(sectionHref ?? '')[0]);
      spine = sections.findIndex((section) => String(section.id) === id || section.href === id);
    } catch {
      return -1;
    }
  }
  if (spine < 0 || spine >= sections.length) return -1;

  let previous = -1;
  const same: number[] = [];
  for (const [i, chapter] of chapters.entries()) {
    if (chapter.startSection === undefined) continue;
    if (chapter.startSection < spine) previous = i;
    if (chapter.startSection === spine) same.push(i);
  }
  if (!same.length) return previous;

  // The live reader range resolves multiple headings in one XHTML and the
  // prefix before a chapter's first anchor without guessing from file hrefs.
  const doc = range?.startContainer.ownerDocument;
  if (range && doc) {
    try {
      let current = previous;
      for (const i of same) {
        const chapter = chapters[i]!;
        if (!chapter.startFragment) {
          current = i;
          continue;
        }
        const anchor = findElementByIdOrName(doc, chapter.startFragment);
        if (!anchor) throw new Error('unavailable anchor in reader document');
        const boundary = doc.createRange();
        boundary.setStartBefore(anchor);
        boundary.collapse(true);
        if (range.compareBoundaryPoints(0, boundary) >= 0) current = i;
        else break;
      }
      return current;
    } catch {
      // Some rendered documents rewrite anchors; use the exact TOC link below.
    }
  }

  const exact = same.find((i) => chapters[i]!.href && chapters[i]!.href === sectionHref);
  if (exact !== undefined && (chapters[exact]!.startFragment || same.length === 1)) return exact;
  if (same.length === 1 && !chapters[same[0]!]!.startFragment) return same[0]!;
  // No position or unambiguous TOC link: never copy a potentially wrong chapter.
  return -1;
};

/** Eager compatibility helper for tests; the UI uses createChapterIndex. */
export const extractChapters = async (bookDoc: BookDocLike): Promise<ExtractionResult> => {
  const index = await createChapterIndex(bookDoc);
  const chapters: ExtractedChapter[] = [];
  const warnings = [...index.warnings];
  for (const [i, chapter] of index.chapters.entries()) {
    try {
      const content = await chapter.read();
      chapters.push({ title: chapter.title, href: chapter.href, content });
    } catch (err) {
      warnings.push({ chapter: i + 1, message: String(err) });
    }
  }
  return { chapters, warnings };
};
