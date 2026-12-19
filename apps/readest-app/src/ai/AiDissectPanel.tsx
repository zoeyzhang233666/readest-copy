import clsx from 'clsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AiOutlineClose, AiOutlineCopy } from 'react-icons/ai';

import { useTranslation } from '@/hooks/useTranslation';
import type { useAiDissect } from '@/ai/useAiDissect';
import { getBookProgress } from '@/ai/progress';
import PromptLibraryDialog from './PromptLibraryDialog';

const LIST_ITEM_HEIGHT = 40;
const OVERSCAN = 6;

interface AiDissectPanelProps {
  controller: ReturnType<typeof useAiDissect>;
  onClose: () => void;
}

/** Chapter selection lives in the existing sidebar, not over the reading page. */
const AiDissectPanel = ({ controller, onClose }: AiDissectPanelProps) => {
  const _ = useTranslation();
  const { state, actions, derived, promptLibrary, currentPrompt } = controller;
  const {
    chapters,
    loading,
    copying,
    rangeError,
    error,
    warnings,
    selected,
    rangeInput,
    batchSize,
    includePrompt,
    includeTitles,
    format,
    customMode,
    customPattern,
    previewLoading,
    previewError,
    previewEnabled,
  } = state;
  const { selectedIndices, batchRange, nextBatchRange, preview, stats, progressStats } = derived;
  const [promptDialogOpen, setPromptDialogOpen] = useState(false);
  const [customInput, setCustomInput] = useState(customPattern);
  const [lastToggled, setLastToggled] = useState<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [listHeight, setListHeight] = useState(320);
  const listRef = useRef<HTMLDivElement | null>(null);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const chapterStatus = useMemo(() => {
    const progress = getBookProgress(state.progress, derived.bookHash);
    return { copied: new Set(progress.copied), analyzed: new Set(progress.analyzed) };
  }, [state.progress, derived.bookHash]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => setListHeight(el.clientHeight || 320);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading, error]);

  useEffect(() => {
    setLastToggled(null);
    listRef.current?.scrollTo?.({ top: 0 });
    setScrollTop(0);
  }, [chapters]);

  const visibleStart = Math.max(0, Math.floor(scrollTop / LIST_ITEM_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(listHeight / LIST_ITEM_HEIGHT) + OVERSCAN * 2;
  const visibleChapters = chapters.slice(visibleStart, visibleStart + visibleCount);
  const canCopySelection = !copying && selectedIndices.length > 0 && !rangeError;

  const selectChapter = (index: number, shift: boolean) => {
    if (shift && lastToggled !== null) {
      const start = Math.min(lastToggled, index);
      const end = Math.max(lastToggled, index);
      actions.selectOnly(Array.from({ length: end - start + 1 }, (_, i) => start + i));
    } else {
      actions.toggleChapter(index, true);
    }
    setLastToggled(index);
  };

  return (
    <section className='flex h-full min-h-0 flex-col' aria-label={_('章节复制')}>
      <div className='border-base-300/50 flex shrink-0 items-center justify-between border-b px-3 py-2'>
        <h2 className='text-sm font-semibold'>{_('章节复制')}</h2>
        <button
          type='button'
          className='btn btn-ghost btn-xs'
          aria-label={_('关闭章节复制')}
          onClick={onClose}
        >
          <AiOutlineClose size={15} />
        </button>
      </div>

      {loading ? (
        <p className='text-base-content/60 p-4 text-sm'>{_('正在加载章节目录…')}</p>
      ) : error ? (
        <p role='alert' className='text-error p-4 text-sm'>
          {error}
        </p>
      ) : (
        <div className='flex min-h-0 flex-1 flex-col overflow-y-auto'>
          <div className='border-base-300/50 shrink-0 space-y-2 border-b px-3 py-2'>
            <label className='block text-xs font-medium' htmlFor='chapter-copy-range'>
              {_('章节范围')}
            </label>
            <input
              id='chapter-copy-range'
              dir='ltr'
              value={rangeInput}
              onChange={(event) => actions.setRangeInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && canCopySelection) {
                  event.preventDefault();
                  void actions.copySelected();
                }
              }}
              placeholder={_('如 1-10 或 1,3,5')}
              className='input input-sm eink-bordered w-full'
            />
            {rangeError && (
              <p role='alert' className='text-error text-xs'>
                {rangeError}
              </p>
            )}
            <div className='flex items-center justify-between gap-1 text-xs'>
              <span className='text-base-content/70'>
                {_('已选 {{count}} 章', { count: selectedIndices.length })} / {chapters.length}
              </span>
              <div className='flex gap-1'>
                <button
                  type='button'
                  className='btn btn-ghost btn-xs px-1'
                  onClick={actions.selectAll}
                >
                  {_('全选')}
                </button>
                <button
                  type='button'
                  className='btn btn-ghost btn-xs px-1'
                  onClick={actions.clearSelection}
                >
                  {_('清空')}
                </button>
              </div>
            </div>
            <button
              type='button'
              className='btn btn-contrast btn-sm w-full'
              disabled={!canCopySelection}
              onClick={() => void actions.copySelected()}
            >
              <AiOutlineCopy size={15} />
              {_('复制所选 {{count}} 章', { count: selectedIndices.length })}
            </button>
            <div className='flex items-center gap-1.5'>
              <select
                aria-label={_('复制提示词')}
                value={includePrompt ? (currentPrompt?.id ?? 'missing') : ''}
                className='select select-sm eink-bordered min-w-0 flex-1'
                onChange={(event) => {
                  actions.setIncludePrompt(!!event.target.value);
                  if (event.target.value && event.target.value !== 'missing') {
                    actions.setPromptId(event.target.value);
                  }
                }}
              >
                <option value=''>{_('不加提示词')}</option>
                {includePrompt && !currentPrompt && (
                  <option value='missing'>{_('请先新建提示词')}</option>
                )}
                {promptLibrary.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <button
                type='button'
                className='btn btn-ghost btn-xs shrink-0'
                onClick={() => setPromptDialogOpen(true)}
              >
                {_('管理')}
              </button>
            </div>
          </div>

          <div
            ref={listRef}
            className='min-h-32 flex-1 overflow-y-auto'
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            {chapters.length === 0 && (
              <p className='text-base-content/60 p-3 text-xs'>{_('没有可复制的章节')}</p>
            )}
            <div style={{ height: chapters.length * LIST_ITEM_HEIGHT, position: 'relative' }}>
              {visibleChapters.map((chapter, offset) => {
                const index = visibleStart + offset;
                const title = chapter.title || _('第 {{n}} 章', { n: index + 1 });
                const checked = selectedSet.has(index);
                return (
                  <div
                    key={index}
                    className={clsx(
                      'hover:bg-base-300/50 absolute flex w-full items-center gap-1.5 px-2',
                      checked && 'bg-base-300/50',
                    )}
                    style={{ height: LIST_ITEM_HEIGHT, top: index * LIST_ITEM_HEIGHT }}
                  >
                    <label
                      className='flex min-w-0 flex-1 cursor-pointer items-center gap-2'
                      title={title}
                    >
                      <input
                        type='checkbox'
                        className='checkbox checkbox-primary checkbox-sm shrink-0'
                        aria-label={`${index + 1}. ${title}`}
                        checked={checked}
                        onChange={(event) =>
                          selectChapter(index, (event.nativeEvent as MouseEvent).shiftKey === true)
                        }
                      />
                      <span className='text-base-content/50 shrink-0 text-xs tabular-nums'>
                        {index + 1}
                      </span>
                      <span className='min-w-0 flex-1 truncate text-sm'>{title}</span>
                    </label>
                    {(chapterStatus.copied.has(index) || chapterStatus.analyzed.has(index)) && (
                      <span
                        className='text-base-content/50 shrink-0 text-xs'
                        title={chapterStatus.analyzed.has(index) ? _('已分析') : _('已复制')}
                      >
                        ✓
                      </span>
                    )}
                    <button
                      type='button'
                      className='btn btn-ghost btn-xs shrink-0 px-1'
                      title={_('复制本章')}
                      aria-label={`${_('复制本章')}：${title}`}
                      disabled={copying}
                      onClick={() => void actions.copyChapter(index)}
                    >
                      <AiOutlineCopy size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <details
            className='border-base-300/50 shrink-0 border-t px-3 py-2 text-xs'
            onToggle={(event) => actions.setPreviewEnabled(event.currentTarget.open)}
          >
            <summary className='cursor-pointer font-medium'>{_('更多选项')}</summary>
            <div className='mt-2 space-y-2'>
              <div className='flex flex-wrap items-center gap-1'>
                <label className='flex items-center gap-1'>
                  {_('每批')}
                  <input
                    type='number'
                    min={1}
                    value={batchSize}
                    onChange={(event) => actions.setBatchSize(Number(event.target.value) || 1)}
                    className='input input-xs eink-bordered w-14'
                  />
                  {_('章')}
                </label>
                <button
                  type='button'
                  className='btn btn-ghost btn-xs'
                  onClick={actions.goPrevBatch}
                >
                  {_('上一批')}
                </button>
                <button
                  type='button'
                  className='btn btn-ghost btn-xs'
                  onClick={actions.goNextBatch}
                >
                  {_('下一批')}
                </button>
              </div>
              <p className='text-base-content/60'>
                {batchRange || '—'} · {_('下一批')} {nextBatchRange || '—'}
              </p>
              <button
                type='button'
                className='btn btn-outline btn-sm w-full'
                disabled={!canCopySelection}
                onClick={() => void actions.goNextBatchAndCopy()}
              >
                {_('复制并进入下一批')}
              </button>
              <div className='flex flex-wrap items-center gap-2'>
                <label className='flex items-center gap-1'>
                  <input
                    type='checkbox'
                    className='checkbox checkbox-xs'
                    checked={includeTitles}
                    onChange={(event) => actions.setIncludeTitles(event.target.checked)}
                  />
                  {_('包含章节标题')}
                </label>
                <select
                  value={format}
                  aria-label={_('复制格式')}
                  className='select select-xs eink-bordered'
                  onChange={(event) =>
                    actions.setFormat(event.target.value as 'plain' | 'markdown')
                  }
                >
                  <option value='plain'>{_('纯文本')}</option>
                  <option value='markdown'>Markdown</option>
                </select>
              </div>
              <div className='flex flex-wrap gap-1'>
                <button
                  type='button'
                  className='btn btn-ghost btn-xs'
                  onClick={actions.invertSelection}
                >
                  {_('反选')}
                </button>
                <button
                  type='button'
                  className='btn btn-ghost btn-xs'
                  onClick={() => actions.markAnalyzedSelected(true)}
                >
                  {_('标记分析完成')}
                </button>
                <button
                  type='button'
                  className='btn btn-ghost btn-xs'
                  onClick={() => actions.markAnalyzedSelected(false)}
                >
                  {_('取消分析标记')}
                </button>
              </div>
              <p className='text-base-content/60'>
                {_('已复制 {{count}}', { count: progressStats.copiedCount })} ·{' '}
                {_('已分析 {{count}}', { count: progressStats.analyzedCount })}
              </p>
              <input
                value={customInput}
                onChange={(event) => setCustomInput(event.target.value)}
                placeholder={_('章节正则，如 第[0-9]+章')}
                className='input input-sm eink-bordered w-full'
              />
              <div className='flex gap-1'>
                <button
                  type='button'
                  className='btn btn-outline btn-xs'
                  onClick={() => void actions.reRecognize(customInput)}
                >
                  {_('重新识别')}
                </button>
                {customMode && (
                  <button
                    type='button'
                    className='btn btn-ghost btn-xs'
                    onClick={actions.clearCustomRecognition}
                  >
                    {_('恢复原目录')}
                  </button>
                )}
                <button
                  type='button'
                  className='btn btn-ghost btn-xs'
                  onClick={() => {
                    if (window.confirm(_('确定清除当前目录的拆书进度？'))) actions.resetProgress();
                  }}
                >
                  {_('重置进度')}
                </button>
              </div>
              {previewEnabled && (
                <>
                  <p className='text-base-content/60'>
                    {_('总计 {{chars}} 字', { chars: stats.totalChars })} ·{' '}
                    {_('Token 约 {{tokens}}（估算）', { tokens: stats.estimatedTokens })}
                  </p>
                  {previewLoading && <p>{_('正在读取选中正文…')}</p>}
                  {previewError && (
                    <p role='alert' className='text-error'>
                      {previewError}
                    </p>
                  )}
                  <textarea
                    readOnly
                    value={preview}
                    aria-label={_('复制内容预览')}
                    className='textarea textarea-sm eink-bordered h-24 w-full resize-none'
                  />
                </>
              )}
              {warnings.slice(0, 3).map((warning, index) => (
                <p key={index} className='text-warning'>
                  {warning}
                </p>
              ))}
            </div>
          </details>
        </div>
      )}
      {promptDialogOpen &&
        createPortal(
          <PromptLibraryDialog
            library={promptLibrary}
            onClose={() => setPromptDialogOpen(false)}
          />,
          document.body,
        )}
    </section>
  );
};

export default AiDissectPanel;
