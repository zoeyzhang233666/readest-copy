import React, { useMemo, useState } from 'react';
import { AiOutlineClose, AiOutlinePlus, AiOutlineDelete } from 'react-icons/ai';
import { BsStar, BsStarFill } from 'react-icons/bs';

import { useTranslation } from '@/hooks/useTranslation';
import type { UsePromptLibrary } from '@/ai/usePromptLibrary';
import { exportPromptLibrary, validatePromptDraft, type PromptItem } from '@/ai/promptLibrary';
import { eventDispatcher } from '@/utils/event';

interface PromptLibraryDialogProps {
  onClose: () => void;
  library: UsePromptLibrary;
}

interface PromptFormState {
  id: string | null;
  name: string;
  category: string;
  content: string;
}

const emptyForm = (): PromptFormState => ({ id: null, name: '', category: '', content: '' });

const PromptLibraryDialog: React.FC<PromptLibraryDialogProps> = ({ onClose, library }) => {
  const _ = useTranslation();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [form, setForm] = useState<PromptFormState>(emptyForm());
  const [formError, setFormError] = useState<string | null>(null);

  const items = useMemo(() => {
    const filtered = library
      .filter(query)
      .filter((item) => !category || item.category === category);
    return filtered;
  }, [library, query, category]);

  const categories = useMemo(() => {
    const set = new Set(library.items.map((item) => item.category || '未分类'));
    return [...set].sort();
  }, [library.items]);

  const startEdit = (item: PromptItem) => {
    setForm({ id: item.id, name: item.name, category: item.category, content: item.content });
    setFormError(null);
  };

  const submit = () => {
    const error = validatePromptDraft(form);
    if (error) {
      setFormError(_(error));
      return;
    }
    if (form.id) {
      library.editPrompt(form.id, {
        name: form.name,
        category: form.category,
        content: form.content,
      });
    } else {
      library.createPrompt({ name: form.name, category: form.category, content: form.content });
    }
    setForm(emptyForm());
    setFormError(null);
  };

  const handleExport = () => {
    const json = exportPromptLibrary(library.library);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `readest-copy-prompts-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (file: File) => {
    const text = await file.text();
    const result = library.importJson(text, 'merge');
    if (result.ok) {
      eventDispatcher.dispatch('toast', { message: _('导入成功'), type: 'success' });
    } else {
      eventDispatcher.dispatch('toast', {
        message: result.error ?? _('导入失败'),
        type: 'error',
      });
    }
  };

  return (
    <div
      className='fixed inset-0 z-[120] flex items-center justify-center bg-black/40'
      onClick={onClose}
    >
      <div
        className='bg-base-100 border-base-300/50 flex h-[min(620px,86vh)] w-[min(720px,94vw)] flex-col rounded-2xl border shadow-2xl'
        onClick={(e) => e.stopPropagation()}
      >
        <div className='border-base-300/50 flex items-center justify-between border-b px-5 py-3'>
          <h3 className='text-base font-semibold'>{_('提示词库')}</h3>
          <button
            className='btn btn-ghost h-8 min-h-8 w-8 p-0'
            onClick={onClose}
            aria-label={_('关闭')}
          >
            <AiOutlineClose size={18} />
          </button>
        </div>

        <div className='flex min-h-0 flex-1'>
          {/* List side */}
          <div className='flex w-1/2 min-w-0 flex-col border-r border-base-300/50'>
            <div className='flex gap-2 border-b border-base-300/50 px-3 py-2'>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={_('搜索提示词')}
                className='input input-sm min-w-0 flex-1'
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className='select select-sm w-auto max-w-32 text-xs'
              >
                <option value=''>{_('全部分类')}</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className='min-h-0 flex-1 overflow-y-auto px-2 py-2'>
              {items.length === 0 && (
                <div className='text-base-content/50 px-3 py-6 text-center text-sm'>
                  {_('暂无提示词')}
                </div>
              )}
              {items.map((item) => (
                <div
                  key={item.id}
                  className='hover:bg-base-200/60 group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2'
                  onClick={() => startEdit(item)}
                >
                  <button
                    className='shrink-0'
                    onClick={(e) => {
                      e.stopPropagation();
                      library.toggleFavoriteById(item.id);
                    }}
                    aria-label={_('收藏')}
                  >
                    {item.favorite ? (
                      <BsStarFill size={14} className='text-warning' />
                    ) : (
                      <BsStar size={14} className='text-base-content/40' />
                    )}
                  </button>
                  <div className='min-w-0 flex-1'>
                    <div className='truncate text-sm font-medium'>{item.name}</div>
                    <div className='text-base-content/50 truncate text-xs'>
                      {item.category || '未分类'}
                    </div>
                  </div>
                  {library.library.defaultPromptId === item.id && (
                    <span className='text-primary shrink-0 text-[10px]'>{_('默认')}</span>
                  )}
                </div>
              ))}
            </div>
            <div className='flex gap-2 border-t border-base-300/50 px-3 py-2'>
              <button className='btn btn-primary btn-sm' onClick={() => setForm(emptyForm())}>
                <AiOutlinePlus size={14} />
                {_('新建')}
              </button>
              <button className='btn btn-outline btn-sm' onClick={handleExport}>
                {_('导出 JSON')}
              </button>
              <label className='btn btn-outline btn-sm'>
                {_('导入')}
                <input
                  type='file'
                  accept='application/json,.json'
                  className='hidden'
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImport(file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {/* Editor side */}
          <div className='flex w-1/2 min-w-0 flex-col p-3'>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={_('提示词名称')}
              className='input input-sm mb-2'
            />
            <input
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              placeholder={_('分类（如 网文 / 专业书）')}
              className='input input-sm mb-2'
            />
            <textarea
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              placeholder={_(
                '提示词正文，支持 {{book_name}}、{{chapter_range}}、{{chapter_count}}、{{content}}',
              )}
              className='textarea textarea-bordered min-h-0 flex-1 resize-none text-sm leading-relaxed'
            />
            {formError && <div className='text-error mt-1 text-xs'>{formError}</div>}
            <div className='mt-2 flex items-center gap-2'>
              <button className='btn btn-primary btn-sm' onClick={submit}>
                {form.id ? _('保存修改') : _('添加提示词')}
              </button>
              {form.id && (
                <>
                  <button
                    className='btn btn-outline btn-sm'
                    onClick={() => library.duplicatePromptById(form.id!)}
                  >
                    {_('复制')}
                  </button>
                  <button
                    className='btn btn-outline btn-sm'
                    onClick={() => {
                      if (library.library.defaultPromptId === form.id)
                        library.makeDefault(undefined);
                      else library.makeDefault(form.id ?? undefined);
                    }}
                  >
                    {library.library.defaultPromptId === form.id ? _('取消默认') : _('设为默认')}
                  </button>
                  <button
                    className='btn btn-ghost btn-sm ms-auto text-error'
                    onClick={() => {
                      library.removePrompt(form.id!);
                      setForm(emptyForm());
                    }}
                  >
                    <AiOutlineDelete size={14} />
                    {_('删除')}
                  </button>
                </>
              )}
              {form.id && (
                <button className='btn btn-ghost btn-sm' onClick={() => setForm(emptyForm())}>
                  {_('取消')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PromptLibraryDialog;

