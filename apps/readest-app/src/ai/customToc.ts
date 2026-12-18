export interface CustomChapter {
  title: string;
  content: string;
}
export interface CustomTocResult {
  chapters: CustomChapter[];
  error?: string;
}

const makeTitleRegex = (pattern: string): RegExp | null => {
  try {
    return new RegExp(pattern, 'gmu');
  } catch {
    return null;
  }
};
export const validateCustomChapterRegex = (pattern: string): string | null => {
  if (!pattern?.trim()) return '请输入章节识别正则表达式';
  if (!makeTitleRegex(pattern)) return '正则表达式无效，请检查语法';
  return null;
};

export const reSplitChapters = (fullText: string, pattern: string): CustomTocResult => {
  const error = validateCustomChapterRegex(pattern);
  if (error) return { chapters: [], error };
  const text = fullText.replace(/\r\n?/gu, '\n');
  const regex = makeTitleRegex(pattern)!;
  const chapters: CustomChapter[] = [];
  let title: string | undefined;
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (!match[0].trim()) return { chapters: [], error: '章节标题不能匹配空字符串' };
    const content = text.slice(start, match.index).trim();
    if (title !== undefined) chapters.push({ title, content });
    else if (content) chapters.push({ title: '前言', content });
    title = match[0].trim();
    start = match.index + match[0].length;
  }
  if (title === undefined) return { chapters: [], error: '未匹配到任何章节标题，请调整正则表达式' };
  chapters.push({ title, content: text.slice(start).trim() });
  return { chapters };
};
