// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AiDissectPanel from '@/ai/AiDissectPanel';
import { useAiDissect } from '@/ai/useAiDissect';
import type { BookDocLike } from '@/ai/chapterExtract';

const h = vi.hoisted(() => ({
  bookData: null as { book: { title: string }; bookDoc: BookDocLike } | null,
  position: { index: 1, sectionHref: 'second' },
  clipboard: vi.fn(async (_text: string) => true),
  dispatch: vi.fn(),
  read: vi.fn(),
}));

vi.mock('@/store/bookDataStore', () => ({ useBookData: () => h.bookData }));
vi.mock('@/store/readerProgressStore', () => ({ getBookProgress: () => h.position }));
vi.mock('@/utils/clipboard', () => ({ writeTextToClipboard: h.clipboard }));
vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, options?: Record<string, string | number>) =>
    key.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? '')),
}));
vi.mock('@/utils/event', () => ({ eventDispatcher: { dispatch: h.dispatch } }));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  h.position = { index: 1, sectionHref: 'second' };
  h.bookData = {
    book: { title: '测试小说' },
    bookDoc: {
      toc: [
        { label: '第一章', href: 'first' },
        { label: '第二章', href: 'second' },
      ],
      sections: ['first', 'second'].map((id, index) => ({
        id,
        async createDocument() {
          h.read(id);
          const doc = document.implementation.createHTMLDocument('');
          doc.body.innerHTML = index === 0 ? '<p>甲正文</p>' : '<p>乙正文</p>';
          return doc;
        },
      })),
      splitTOCHref: (href) => href.split('#'),
    },
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('sidebar chapter copy', () => {
  it('does not preload the first batch, and copies the live chapter instead of the selected range', async () => {
    const { result } = renderHook(() => useAiDissect('book-1'));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    expect(result.current.derived.selectedIndices).toEqual([]);
    expect(h.read).not.toHaveBeenCalled();
    act(() => result.current.actions.setRangeInput('1'));
    await act(async () => {
      await result.current.actions.copyCurrentChapter();
    });
    expect(h.clipboard).toHaveBeenCalledWith('【第二章】\n乙正文');
    expect(h.read).toHaveBeenCalledWith('second');
    expect(h.read).not.toHaveBeenCalledWith('first');
  });

  it('copies a checked chapter or a typed range directly from the batch panel', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const Panel = () => (
      <AiDissectPanel controller={useAiDissect('book-1', true)} onClose={vi.fn()} />
    );
    render(<Panel />);
    const first = await screen.findByRole('checkbox', { name: '1. 第一章' });
    fireEvent.click(first);
    fireEvent.click(screen.getByRole('button', { name: '复制所选 1 章' }));
    await waitFor(() => expect(h.clipboard).toHaveBeenLastCalledWith('【第一章】\n甲正文'));
    fireEvent.change(screen.getByLabelText('章节范围'), { target: { value: '1-2' } });
    fireEvent.click(screen.getByRole('button', { name: '复制所选 2 章' }));
    await waitFor(() =>
      expect(h.clipboard).toHaveBeenLastCalledWith('【第一章】\n甲正文\n\n【第二章】\n乙正文'),
    );
  });

  it('uses the saved prompt preference for both current and range copy', async () => {
    const { result, unmount } = renderHook(() => useAiDissect('book-1', true));
    await waitFor(() => expect(result.current.state.loading).toBe(false));
    act(() =>
      result.current.promptLibrary.createPrompt({ name: '分析', category: '', content: '请分析' }),
    );
    act(() => result.current.actions.setIncludePrompt(true));
    await act(async () => {
      await result.current.actions.copyCurrentChapter();
    });
    expect(h.clipboard).toHaveBeenLastCalledWith('请分析\n\n【第二章】\n乙正文');
    act(() => result.current.actions.setRangeInput('1-2'));
    await act(async () => {
      await result.current.actions.copySelected();
    });
    expect(h.clipboard).toHaveBeenLastCalledWith(
      '请分析\n\n【第一章】\n甲正文\n\n【第二章】\n乙正文',
    );
    unmount();

    const next = renderHook(() => useAiDissect('book-2'));
    await waitFor(() => expect(next.result.current.state.loading).toBe(false));
    expect(next.result.current.state.includePrompt).toBe(true);
    await act(async () => {
      await next.result.current.actions.copyCurrentChapter();
    });
    expect(h.clipboard).toHaveBeenLastCalledWith('请分析\n\n【第二章】\n乙正文');
    act(() => next.result.current.actions.setIncludePrompt(false));
    await act(async () => {
      await next.result.current.actions.copyCurrentChapter();
    });
    expect(h.clipboard).toHaveBeenLastCalledWith('【第二章】\n乙正文');
  });
});
