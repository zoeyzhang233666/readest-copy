import clsx from 'clsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiOutlineClose, AiOutlineCopy, AiOutlineRight, AiOutlineLeft } from 'react-icons/ai';
import { BsMagic } from 'react-icons/bs';

import { useAiDissectStore } from '@/ai/aiDissectStore';
import { useThemeStore } from '@/store/themeStore';
import { useTranslation } from '@/hooks/useTranslation';
import { getDirFromUILanguage } from '@/utils/rtl';
import { useAiDissect } from '@/ai/useAiDissect';
import { usePromptLibrary } from '@/ai/usePromptLibrary';
import { getBookProgress } from '@/ai/progress';
import useShortcuts from '@/hooks/useShortcuts';
import PromptLibraryDialog from './PromptLibraryDialog';

const LIST_ITEM_HEIGHT = 40;
const OVERSCAN = 6;

interface AiDissectPanelProps {
  bookKey: string;
}

const AiDissectPanel: React.FC<AiDissectPanelProps> = ({ bookKey }) => {
  const _ = useTranslation();
  const { isAiPanelVisible, setAiPanelVisible } = useAiDissectStore();
  const { safeAreaInsets } = useThemeStore();
  const promptLibrary = usePromptLibrary();

  const { state, actions, derived } = useAiDissect(bookKey);
  const {
    chapters,
    loading,
    copying,
    previewLoading,
    previewError,
    rangeError,
    error,
    warnings,
    selected,
    rangeInput,
    batchSize,
    includePrompt,
    promptId,

    includeTitles,
    format,
    customMode,
    customPattern,
  } = state;
  const { selectedIndices, batchRange, nextBatchRange, preview, stats, progressStats } = derived;

  const currentPrompt = promptLibrary.items.find((item) => item.id === promptId);
  const fallbackPrompt = promptLibrary.defaultPrompt ?? promptLibrary.items[0];
  const { setPromptId, setPromptBody } = actions;
  useEffect(() => {
    if (includePrompt && !currentPrompt && fallbackPrompt) {
      setPromptId(fallbackPrompt.id);
      setPromptBody(fallbackPrompt.content);
    } else {
      setPromptBody(currentPrompt?.content ?? '');
    }
  }, [includePrompt, currentPrompt, fallbackPrompt, setPromptBody, setPromptId]);

  const [promptDialogOpen, setPromptDialogOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customInput, setCustomInput] = useState(customPattern);
  const [lastToggled, setLastToggled] = useState<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [listHeight, setListHeight] = useState(600);
  const listRef = useRef<HTMLDivElement | null>(null);
  const uiRtl = getDirFromUILanguage() === 'rtl';

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => setListHeight(el.clientHeight || 600);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading, error]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const chapterStatus = useMemo(() => {
    const bookProgress = getBookProgress(state.progress, derived.bookHash);
    return {
      copied: new Set(bookProgress.copied),
      analyzed: new Set(bookProgress.analyzed),
    };
  }, [state.progress, derived.bookHash]);

  const handleChapterClick = useCallback(
    (index: number, event: React.MouseEvent) => {
      if (event.shiftKey && lastToggled !== null) {
        const low = Math.min(lastToggled, index);
        const high = Math.max(lastToggled, index);
        const range = chapters.map((_, i) => i).filter((i) => i >= low && i <= high);
        actions.selectOnly(range);
        return;
      }
      actions.toggleChapter(index, true);
      setLastToggled(index);
    },
    [actions, chapters.length, lastToggled],
  );

  const visibleStart = Math.max(0, Math.floor(scrollTop / LIST_ITEM_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(listHeight / LIST_ITEM_HEIGHT) + OVERSCAN * 2;
  const visibleChapters = chapters.slice(visibleStart, visibleStart + visibleCount);
  const totalHeight = chapters.length * LIST_ITEM_HEIGHT;

  useShortcuts(
    {
      onAiCopySelectedChapters: () => {
        void actions.copySelected();
        return true;
      },
      onAiCopyCurrentChapter: () => {
        void actions.copyCurrentChapter();
        return true;
      },
      onAiCopyAndNextBatch: () => {
        void actions.goNextBatchAndCopy();
        return true;
      },
      onAiPreviousBatch: () => {
        actions.goPrevBatch();
        return true;
      },
      onAiNextBatch: () => {
        actions.goNextBatch();
        return true;
      },
    },
    [actions],
  );

  if (!isAiPanelVisible) return null;

  const promptOptions = [
    ...(promptLibrary.items.length ? [] : [{ value: '', label: _('请先新建提示词') }]),
    ...promptLibrary.items.map((item) => ({ value: item.id, label: item.name })),
  ];

  return (
    <div
      className='ai-dissect-panel bg-base-100 border-base-300/50 fixed top-0 z-[100] flex h-full flex-col border-l shadow-xl'
      style={{
        ...(uiRtl ? { left: 0 as const } : { right: 0 as const }),
        width: 'min(480px, 95vw)',
        paddingTop: safeAreaInsets?.top ?? 0,
      }}
    >
      <div className='border-base-300/50 flex items-center justify-between border-b px-4 py-3'>
        <h2 className='flex items-center gap-2 text-base font-semibold'>
          <BsMagic className='text-primary' />
          {_('AI 拆书')}
        </h2>
        <button
          className='btn btn-ghost h-8 min-h-8 w-8 p-0'
          onClick={() => setAiPanelVisible(false)}
          aria-label={_('关闭')}
        >
          <AiOutlineClose size={18} />
        </button>
      </div>

      {loading && (
        <div className='text-base-content/60 px-4 py-8 text-center text-sm'>
          {_('正在加载章节目录…')}
        </div>
      )}

      {!loading && error && (
        <div className='px-4 py-6 text-center'>
          <div className='text-error mb-3 text-sm'>{error}</div>
          <button className='btn btn-outline btn-sm' onClick={() => setAiPanelVisible(false)}>
            {_('关闭')}
          </button>
        </div>
      )}

      {!loading && !error && (
        <div className='flex min-h-0 flex-1 flex-col overflow-y-auto'>
          {/* Progress strip */}
          <div className='border-base-300/50 border-b px-4 py-3'>
            <div className='mb-1.5 flex items-center justify-between text-xs'>
              <span className='text-base-content/70'>
                {_('拆书进度')} {progressStats.analyzedCount}/{progressStats.total}
              </span>
              <span className='font-semibold'>{progressStats.percent}%</span>
            </div>
            <progress
              className='progress progress-primary h-2 w-full'
              value={progressStats.percent}
              max={100}
            />
            <div className='text-base-content/60 mt-1.5 flex flex-wrap gap-x-3 text-xs'>
              <span>{_('共 {{count}} 章', { count: progressStats.total })}</span>
              <span>{_('已复制 {{count}}', { count: progressStats.copiedCount })}</span>
              <span>{_('已分析 {{count}}', { count: progressStats.analyzedCount })}</span>
            </div>
          </div>

          {/* Batch controls */}
          <div className='border-base-300/50 flex items-center gap-2 border-b px-4 py-2.5'>
            <span className='text-xs'>{_('每批')}</span>
            <input
              type='number'
              min={1}
              value={batchSize}
              onChange={(e) => actions.setBatchSize(Number(e.target.value) || 1)}
              className='input input-sm w-16 text-center'
            />
            <span className='text-xs'>{_('章')}</span>
            <div className='ms-auto flex items-center gap-1'>
              <button
                className='btn btn-ghost btn-sm h-8 min-h-8 px-2'
                onClick={actions.goPrevBatch}
                aria-label={_('上一批')}
              >
                <AiOutlineLeft size={14} />
              </button>
              <span className='text-base-content/80 min-w-16 text-center text-xs'>
                {batchRange}
              </span>
              <button
                className='btn btn-ghost btn-sm h-8 min-h-8 px-2'
                onClick={actions.goNextBatch}
                aria-label={_('下一批')}
              >
                <AiOutlineRight size={14} />
              </button>
            </div>
          </div>
          {nextBatchRange && nextBatchRange !== batchRange && (
            <div className='text-base-content/50 px-4 pb-1 pt-1 text-xs'>
              {_('下一批')}：{nextBatchRange}
            </div>
          )}

          {/* Range input + selection */}
          <div className='border-base-300/50 flex items-center gap-2 border-b px-4 py-2'>
            <input
              value={rangeInput}
              onChange={(e) => actions.setRangeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') actions.applyRange();
              }}
              placeholder={_('如 1-10, 15, 20-30')}
              className='input input-sm min-w-0 flex-1'
            />
            <button className='btn btn-primary btn-sm h-8 min-h-8' onClick={actions.applyRange}>
              {_('选择')}
            </button>
            <button className='btn btn-ghost btn-sm h-8 min-h-8 px-2' onClick={actions.selectAll}>
              {_('全选')}
            </button>
            <button
              className='btn btn-ghost btn-sm h-8 min-h-8 px-2'
              onClick={actions.clearSelection}
            >
              {_('清空')}
            </button>
            <button
              className='btn btn-ghost btn-sm h-8 min-h-8 px-2'
              onClick={actions.invertSelection}
            >
              {_('反选')}
            </button>
          </div>

          {rangeError && (
            <div role='alert' className='text-error px-4 py-1 text-xs'>
              {rangeError}
            </div>
          )}

          {/* Chapter list (virtualized) */}
          <div
            ref={listRef}
            className='min-h-32 flex-1 overflow-y-auto'
            onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
          >
            <div style={{ height: totalHeight, position: 'relative' }}>
              {visibleChapters.map((chapter, offset) => {
                const index = visibleStart + offset;
                const isSelected = selectedSet.has(index);
                const isCopied = chapterStatus.copied.has(index);
                const isAnalyzed = chapterStatus.analyzed.has(index);
                return (
                  <div
                    key={index}
                    className='hover:bg-base-200/60 absolute flex w-full cursor-pointer items-center gap-2 px-4'
                    style={{ height: LIST_ITEM_HEIGHT, top: index * LIST_ITEM_HEIGHT }}
                    onClick={(e) => handleChapterClick(index, e)}
                  >
                    <input
                      type='checkbox'
                      className='checkbox checkbox-primary checkbox-sm pointer-events-none'
                      checked={isSelected}
                      readOnly
                    />
                    <span className='text-base-content/40 w-10 shrink-0 text-right text-xs tabular-nums'>
                      {index + 1}
                    </span>
                    <span
                      className={clsx(
                        'min-w-0 flex-1 truncate text-sm',
                        isSelected ? 'font-medium' : 'text-base-content/80',
                      )}
                    >
                      {chapter.title || `${_('第 {{n}} 章', { n: index + 1 })}`}
                    </span>
                    {isCopied && (
                      <span className='text-base-content/30 shrink-0 text-[10px]'>
                        {_('已复制')}
                      </span>
                    )}
                    {isAnalyzed && (
                      <span className='text-success shrink-0 text-[10px]'>{_('已分析')}</span>
                    )}
                    <button
                      type='button'
                      className='btn btn-ghost btn-xs shrink-0'
                      title={_('复制本章')}
                      aria-label={`复制第 ${index + 1} 项：${chapter.title}`}
                      disabled={copying}
                      onClick={(e) => {
                        e.stopPropagation();
                        void actions.copyChapter(index);
                      }}
                    >
                      <AiOutlineCopy size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Prompt + format */}
          <div className='border-base-300/50 border-t px-4 py-2.5'>
            <div className='mb-2 flex items-center gap-2'>
              <input
                type='checkbox'
                className='checkbox checkbox-primary checkbox-sm'
                checked={includePrompt}
                onChange={(e) => actions.setIncludePrompt(e.target.checked)}
              />
              <span className='text-sm'>{_('添加提示词')}</span>
              <button
                className='btn btn-ghost btn-xs ms-auto h-7 min-h-7 px-2 text-xs'
                onClick={() => setPromptDialogOpen(true)}
              >
                {_('管理提示词')}
              </button>
            </div>
            {includePrompt && (
              <select
                value={currentPrompt?.id ?? fallbackPrompt?.id ?? ''}
                onChange={(e) => {
                  const id = e.target.value;
                  actions.setPromptId(id);
                  const item = promptLibrary.items.find((p) => p.id === id);
                  actions.setPromptBody(item?.content ?? '');
                }}
                className='select select-sm mb-2 w-full'
              >
                {promptOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            )}
            <div className='flex items-center gap-3 text-sm'>
              <label className='flex items-center gap-1.5'>
                <input
                  type='checkbox'
                  className='checkbox checkbox-primary checkbox-sm'
                  checked={includeTitles}
                  onChange={(e) => actions.setIncludeTitles(e.target.checked)}
                />
                <span className='text-xs'>{_('包含章节标题')}</span>
              </label>
              <select
                value={format}
                onChange={(e) => actions.setFormat(e.target.value as 'plain' | 'markdown')}
                className='select select-sm h-8 min-h-8 w-auto text-xs'
              >
                <option value='plain'>{_('纯文本')}</option>
                <option value='markdown'>Markdown</option>
              </select>
              <button
                className='btn btn-ghost btn-xs ms-auto h-7 min-h-7 px-2 text-xs'
                onClick={() => setCustomOpen((open) => !open)}
              >
                {_('自定义识别')}
              </button>
            </div>
            {customOpen && (
              <div className='mt-2 rounded-lg bg-base-200/60 p-2'>
                <div className='mb-2 flex items-center gap-2'>
                  <input
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    placeholder={_('章节正则，如 第[0-9]+章')}
                    className='input input-sm min-w-0 flex-1'
                  />
                  <button
                    className='btn btn-primary btn-sm h-8 min-h-8'
                    onClick={() => void actions.reRecognize(customInput)}
                  >
                    {_('重新识别')}
                  </button>
                </div>
                {customMode && (
                  <button
                    className='btn btn-ghost btn-xs h-7 min-h-7 px-2 text-xs'
                    onClick={actions.clearCustomRecognition}
                  >
                    {_('恢复原目录')}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Stats + preview */}
          <div className='border-base-300/50 border-t px-4 py-2.5'>
            <div className='text-base-content/60 mb-1.5 flex flex-wrap gap-x-3 text-xs'>
              <span>{_('已选 {{count}} 章', { count: selectedIndices.length })}</span>
              <span>{_('正文 {{chars}} 字', { chars: stats.contentChars })}</span>
              <span>{_('提示词 {{chars}} 字', { chars: stats.promptChars })}</span>
              <span>{_('总计 {{chars}} 字', { chars: stats.totalChars })}</span>
              <span>{_('Token 约 {{tokens}}（估算）', { tokens: stats.estimatedTokens })}</span>
            </div>
            {previewLoading && (
              <div className='text-base-content/60 text-xs'>正在读取选中正文…</div>
            )}
            {previewError && (
              <div role='alert' className='text-error text-xs'>
                {previewError}
              </div>
            )}
            <textarea
              readOnly
              value={preview}
              placeholder={_('选择章节后此处显示最终复制内容预览')}
              className='textarea textarea-bordered textarea-sm h-28 w-full resize-none bg-base-100 text-xs leading-relaxed'
            />
          </div>

          {/* Actions */}
          <div className='border-base-300/50 grid grid-cols-2 gap-2 border-t px-4 py-3'>
            <button
              className='btn btn-primary btn-sm'
              disabled={copying || !selectedIndices.length || !!rangeError}
              onClick={() => void actions.copySelected()}
            >
              <AiOutlineCopy size={14} />
              {copying ? '正在复制…' : _('复制选中章节')}
            </button>
            <button
              className='btn btn-secondary btn-sm'
              disabled={copying || !selectedIndices.length || !!rangeError}
              onClick={() => void actions.goNextBatchAndCopy()}
            >
              <AiOutlineRight size={14} />
              {_('复制并进入下一批')}
            </button>
            <button
              className='btn btn-outline btn-sm'
              onClick={() => actions.markAnalyzedSelected(true)}
            >
              {_('标记分析完成')}
            </button>
            <button
              className='btn btn-outline btn-sm'
              onClick={() => actions.markAnalyzedSelected(false)}
            >
              {_('取消分析标记')}
            </button>
            <button
              className='btn btn-ghost btn-sm col-span-2'
              onClick={() => {
                if (window.confirm('确定清除当前目录的拆书进度？')) actions.resetProgress();
              }}
            >
              {_('重置本书进度')}
            </button>
          </div>

          {warnings.length > 0 && (
            <div className='border-base-300/50 text-warning border-t px-4 py-2 text-xs'>
              {warnings.slice(0, 3).map((warning, index) => (
                <div key={index}>{warning}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {promptDialogOpen && (
        <PromptLibraryDialog library={promptLibrary} onClose={() => setPromptDialogOpen(false)} />
      )}
    </div>
  );
};

export default AiDissectPanel;
