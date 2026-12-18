import { describe, expect, it } from 'vitest';
import {
  extractChapters,
  extractSectionRange,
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
