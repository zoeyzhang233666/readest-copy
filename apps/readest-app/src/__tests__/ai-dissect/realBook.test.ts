import { describe, expect, it } from 'vitest';
import { DocumentLoader } from '@/libs/document';
import { createChapterIndex } from '@/ai/chapterExtract';
import { TxtToEpubConverter } from '@/utils/txt';

const chinese = [
  '第一章 开始',
  '城市的清晨十分安静，太阳升起，主人公踏上新的旅程。标记甲。',
  '第二章 继续',
  '故事发生了变化，他遇到许多新的朋友，并决定继续探索。标记乙。',
  '第三章 结尾',
  '最后大家一起回到了熟悉的地方，迎来了新的希望。标记丙。',
].join('\n\n');

describe('Readest Copy integration with real book parsers', () => {
  it('converts a Chinese TXT file through the actual Readest pipeline', async () => {
    const txt = new File([chinese], '测试小说.txt', { type: 'text/plain' });
    const converted = await new TxtToEpubConverter().convert({ file: txt, language: 'zh' });
    const { book } = await new DocumentLoader(converted.file).open();
    const index = await createChapterIndex(book);
    const chapters = index.chapters.filter((chapter) => /^第[一二三]章/u.test(chapter.title));
    expect(chapters).toHaveLength(3);
    const first = await chapters[0]!.read();
    const second = await chapters[1]!.read();
    const third = await chapters[2]!.read();
    expect(first).toContain('标记甲');
    expect(first).not.toContain('标记乙');
    expect(second).toContain('标记乙');
    expect(second).not.toContain('标记丙');
    expect(third).toContain('标记丙');
  });

  it('extracts chapter bodies from an actual EPUB archive with an EPUB 3 TOC', async () => {
    const { ZipWriter, BlobWriter, TextReader } = await import('@zip.js/zip.js');
    const writer = new ZipWriter(new BlobWriter('application/epub+zip'));
    const files = {
      mimetype: 'application/epub+zip',
      'META-INF/container.xml':
        '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      'content.opf':
        '<package version="3.0" unique-identifier="id" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">test-copy</dc:identifier><dc:title>Sample</dc:title><dc:language>zh</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>',
      'nav.xhtml':
        '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head><body><nav epub:type="toc"><ol><li><a href="one.xhtml">第一章</a></li><li><a href="two.xhtml">第二章</a></li></ol></nav></body></html>',
      'one.xhtml':
        '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>第一章</h1><p>独立正文甲</p></body></html>',
      'two.xhtml':
        '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>第二章</h1><p>独立正文乙</p></body></html>',
    };
    for (const [filename, data] of Object.entries(files)) {
      await writer.add(filename, new TextReader(data), { level: 0 });
    }
    const file = new File([await (await writer.close()).arrayBuffer()], 'real.epub', {
      type: 'application/epub+zip',
    });
    const { book } = await new DocumentLoader(file).open();
    const index = await createChapterIndex(book);
    expect(index.chapters.map((chapter) => chapter.title)).toEqual(['第一章', '第二章']);
    expect(await index.chapters[0]!.read()).toBe('独立正文甲');
    expect(await index.chapters[1]!.read()).toBe('独立正文乙');
  });
});
