import { describe, expect, it } from 'vitest';
import {
  createChapterIndex,
  extractChapters,
  extractSectionRange,
  resolveCurrentChapter,
  type BookDocLike,
} from '@/ai/chapterExtract';
import { domToPlainText, htmlToPlainText } from '@/ai/copyFormat';

interface FakeSection {
  id: string;
  document: Document;
}

const makeDocument = (html: string): Document => {
  const doc = document.implementation.createHTMLDocument('test');
  doc.body.innerHTML = html;
  return doc;
};

const makeBook = (
  sections: FakeSection[],
  toc: Array<{ label: string; href: string }>,
): BookDocLike => ({
  toc,
  sections: sections.map((s) => ({
    id: s.id,
    href: s.id,
    createDocument: async () => s.document,
  })),
  splitTOCHref: (href) => href.split('#'),
});

describe('chapter extraction', () => {
  it('extracts multiple chapters from one XHTML file', async () => {
    const d = makeDocument(
      '<h1 id="ch1">第一章</h1><p>第一章的正文。</p><h1 id="ch2">第二章</h1><p>第二章的正文。</p>',
    );
    const book = makeBook(
      [{ id: 'file1', document: d }],
      [
        { label: '第一章', href: 'file1#ch1' },
        { label: '第二章', href: 'file1#ch2' },
      ],
    );
    const result = await extractChapters(book);
    expect(result.chapters).toHaveLength(2);
    expect(result.chapters[0]!.content).toContain('第一章的正文');
    expect(result.chapters[0]!.content).not.toContain('第二章的正文');
  });

  it('keeps a chapter spanning multiple XHTML files together', async () => {
    const d1 = makeDocument('<h1 id="ch1">第一章</h1><p>第一段。</p>');
    const d2 = makeDocument('<p>中间文件，属于第一章。</p>');
    const d3 = makeDocument('<h1 id="ch2">第二章</h1><p>第二段。</p>');
    const book = makeBook(
      [
        { id: 'file1', document: d1 },
        { id: 'file2', document: d2 },
        { id: 'file3', document: d3 },
      ],
      [
        { label: '第一章', href: 'file1#ch1' },
        { label: '第二章', href: 'file3#ch2' },
      ],
    );
    const result = await extractChapters(book);
    expect(result.chapters).toHaveLength(2);
    expect(result.chapters[0]!.content).toContain('中间文件');
    expect(result.chapters[0]!.content).not.toContain('第二段');
  });

  it('drops container entries whose range holds only their own heading', async () => {
    const d = makeDocument('<h1 id="part1">第一卷</h1><h1 id="ch1">第一章</h1><p>正文。</p>');
    const book = makeBook(
      [{ id: 'file1', document: d }],
      [
        { label: '第一卷', href: 'file1#part1' },
        { label: '第一章', href: 'file1#ch1' },
      ],
    );
    const result = await extractChapters(book);
    expect(result.chapters).toHaveLength(1);
    expect(result.chapters[0]!.title).toBe('第一章');
  });

  it('extracts whole-section ranges and plain text without scripts', () => {
    const d = makeDocument('<p>第一段。</p><script>bad()</script><p>第二段。</p>');
    expect(extractSectionRange(d, null, null)).toContain('第二段');
    expect(domToPlainText(d.body, false)).not.toContain('bad()');
    expect(htmlToPlainText('<div><p>你好</p><p>世界</p></div>')).toContain('世界');
  });
});

describe('Readest Copy boundary regressions', () => {
  it('never appends the following file when its TOC link has no fragment', async () => {
    const book = makeBook(
      ['ONE', 'TWO', 'THREE'].map((text, i) => ({
        id: `file${i}`,
        document: makeDocument(`<p>${text}</p>`),
      })),
      ['First', 'Second', 'Third'].map((label, i) => ({ label, href: `file${i}` })),
    );
    const result = await extractChapters(book);
    expect(result.chapters.map((c) => c.content)).toEqual(['ONE', 'TWO', 'THREE']);
  });

  it('includes only the prefix before a next-file anchor', async () => {
    const book = makeBook(
      [
        { id: 'a', document: makeDocument('<p>ONE</p>') },
        { id: 'b', document: makeDocument('<p>CONTINUED</p><h1 id="two">Second</h1><p>TWO</p>') },
      ],
      [
        { label: 'First', href: 'a' },
        { label: 'Second', href: 'b#two' },
      ],
    );
    const result = await extractChapters(book);
    expect(result.chapters.map((c) => c.content)).toEqual(['ONE\n\nCONTINUED', 'TWO']);
  });

  it('keeps original spine order and does not silently copy an invalid anchor', async () => {
    const book = makeBook(
      [
        { id: 'a', document: makeDocument('<p>ONE</p>') },
        { id: 'b', document: makeDocument('<p>TWO</p>') },
      ],
      [
        { label: 'Second', href: 'b' },
        { label: 'First', href: 'a' },
      ],
    );
    expect((await extractChapters(book)).chapters.map((c) => c.content)).toEqual(['ONE', 'TWO']);
    book.toc = [
      { label: 'First', href: 'a#missing' },
      { label: 'Second', href: 'b' },
    ];
    const invalid = await extractChapters(book);
    expect(invalid.warnings.length).toBeGreaterThan(0);
    expect(invalid.chapters.map((c) => c.content)).toEqual(['TWO']);
  });

  it('supports books without TOC by indexing their spine sections', async () => {
    const book = makeBook([{ id: 'a', document: makeDocument('<p>one</p>') }], []);
    expect((await extractChapters(book)).chapters[0]?.content).toBe('one');
  });

  it('retains paragraph line breaks, table cell boundaries and math text', () => {
    expect(
      htmlToPlainText(
        '<p>first<br>second</p><table><tr><td>10</td><td>20</td></tr></table><math><mi>x</mi></math>',
      ),
    ).toContain('first\nsecond');
    expect(htmlToPlainText('<table><tr><td>10</td><td>20</td></tr></table>')).toContain('10 | 20');
    expect(htmlToPlainText('<math><mi>x</mi></math>')).toBe('x');
  });
});

it('indexes a long novel before opening any chapter documents', async () => {
  let reads = 0;
  const book: BookDocLike = {
    toc: Array.from({ length: 1000 }, (_, i) => ({ label: `Chapter ${i + 1}`, href: `file${i}` })),
    sections: Array.from({ length: 1000 }, (_, i) => ({
      id: `file${i}`,
      createDocument: async () => {
        reads++;
        return makeDocument(`<p>Body ${i + 1}</p>`);
      },
    })),
    splitTOCHref: (href) => href.split('#'),
  };
  const index = await createChapterIndex(book);
  expect(index.chapters).toHaveLength(1000);
  expect(reads).toBe(0);
  expect(await index.chapters[99]!.read()).toBe('Body 100');
  expect(await index.chapters[99]!.read()).toBe('Body 100');
  expect(reads).toBe(1);
});

describe('one-click current chapter resolution', () => {
  it('uses the actual reading position for shared XHTML, even when the TOC href is file-only', async () => {
    const doc = makeDocument(
      '<h1 id="one">第一章</h1><p>甲</p><h1 id="two">第二章</h1><p id="reading">乙</p>',
    );
    const book = makeBook(
      [{ id: 'file', document: doc }],
      [
        { label: '第一章', href: 'file#one' },
        { label: '第二章', href: 'file#two' },
      ],
    );
    const { chapters } = await createChapterIndex(book);
    const range = doc.createRange();
    range.selectNodeContents(doc.getElementById('reading')!);
    range.collapse(true);
    expect(resolveCurrentChapter(chapters, book, { index: 0, sectionHref: 'file', range })).toBe(1);
  });

  it('resolves continuation files to their chapter rather than the nearest TOC file', async () => {
    const book = makeBook(
      ['a', 'b', 'c'].map((id) => ({ id, document: makeDocument('<p>正文</p>') })),
      [
        { label: '第一章', href: 'a' },
        { label: '第二章', href: 'c' },
      ],
    );
    const { chapters } = await createChapterIndex(book);
    expect(resolveCurrentChapter(chapters, book, { index: 1, sectionHref: 'a' })).toBe(0);
    expect(resolveCurrentChapter(chapters, book, { index: 2, sectionHref: 'c' })).toBe(1);
  });

  it('handles a book without a TOC, and refuses ambiguous positions without anchors', async () => {
    const doc = makeDocument('<h1 id="a">甲</h1><p>甲</p><h1 id="b">乙</h1><p>乙</p>');
    const noToc = makeBook(
      [
        { id: 'file', document: doc },
        { id: 'other', document: doc },
      ],
      [],
    );
    const index = await createChapterIndex(noToc);
    expect(resolveCurrentChapter(index.chapters, noToc, { index: 1 })).toBe(1);
    const shared = makeBook(
      [{ id: 'file', document: doc }],
      [
        { label: '甲', href: 'file#a' },
        { label: '乙', href: 'file#b' },
      ],
    );
    const sharedIndex = await createChapterIndex(shared);
    expect(
      resolveCurrentChapter(sharedIndex.chapters, shared, { index: 0, sectionHref: 'file' }),
    ).toBe(-1);
    expect(
      resolveCurrentChapter(sharedIndex.chapters, shared, { index: 0, sectionHref: 'file#b' }),
    ).toBe(1);
  });
});
