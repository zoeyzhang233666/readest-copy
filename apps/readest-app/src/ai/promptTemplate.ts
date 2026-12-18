/**
 * Prompt templating and the default "prompt + chapters" copy layout.
 *
 * Template variables:
 *   {{book_name}}     书名
 *   {{chapter_range}} 章节范围
 *   {{chapter_count}} 章节数量
 *   {{content}}       章节正文
 *
 * When the prompt contains {{content}} the assembled chapter text is
 * substituted there; otherwise the chapter text is appended after the
 * prompt. When a prompt is used, it is added exactly once, no matter how
 * many chapters are copied.
 */

export interface PromptTemplateContext {
  book_name: string;
  chapter_range: string;
  chapter_count: number;
  content: string;
}

export interface ChapterBlock {
  title: string;
  content: string;
}

export interface AssembleOptions {
  /** Prompt body; the chapter blocks are not emitted when this is empty. */
  prompt?: string;
  chapters: ChapterBlock[];
  bookName?: string;
  chapterRange?: string;
  /** Join chapters with title headings; false outputs bare content. */
  includeTitles?: boolean;
  /** `plain` keeps the prompt + headings as 【】; `markdown` uses # headings. */
  format?: 'plain' | 'markdown';
}

const VARIABLE_PATTERN = /\{\{\s*(book_name|chapter_range|chapter_count|content)\s*\}\}/gu;

export const renderPromptTemplate = (template: string, context: PromptTemplateContext): string => {
  if (!template) return '';
  return template.replace(VARIABLE_PATTERN, (_match, name: keyof PromptTemplateContext) => {
    const value = context[name];
    return String(value ?? '');
  });
};

export const hasContentVariable = (prompt: string): boolean =>
  /\{\{\s*content\s*\}\}/u.test(prompt);

/** Assemble one chapter's body into plain text, preserving paragraphs. */
export const joinChapterBody = (chapter: ChapterBlock, format: 'plain' | 'markdown'): string => {
  const content = (chapter.content ?? '').trim();
  if (format === 'markdown') {
    const title = chapter.title?.trim();
    return title ? `# ${title}\n\n${content}` : content;
  }
  const title = chapter.title?.trim();
  return title ? `【${title}】\n${content}` : content;
};

export const joinChapters = (
  chapters: ChapterBlock[],
  format: 'plain' | 'markdown',
  includeTitles: boolean,
): string => {
  const blocks = chapters
    .filter((chapter) =>
      includeTitles ? !!chapter.title.trim() || !!chapter.content.trim() : !!chapter.content.trim(),
    )
    .map((chapter) => {
      if (includeTitles) return joinChapterBody(chapter, format);
      return (chapter.content ?? '').trim();
    });
  return blocks.filter((block) => block.length > 0).join('\n\n');
};

export const assembleCopyText = (options: AssembleOptions): string => {
  const { chapters } = options;
  const format = options.format ?? 'plain';
  const includeTitles = options.includeTitles ?? true;

  const chapterText = joinChapters(chapters, format, includeTitles);

  const prompt = (options.prompt ?? '').trim();
  if (!prompt) return chapterText;

  const context: PromptTemplateContext = {
    book_name: options.bookName ?? '',
    chapter_range: options.chapterRange ?? '',
    chapter_count: chapters.length,
    content: chapterText,
  };

  if (hasContentVariable(prompt)) {
    return renderPromptTemplate(prompt, context);
  }

  const renderedPrompt = renderPromptTemplate(prompt, context);
  if (!chapterText) return renderedPrompt;
  return `${renderedPrompt}\n\n${chapterText}`;
};
