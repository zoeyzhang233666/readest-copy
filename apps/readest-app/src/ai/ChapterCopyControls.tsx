import clsx from 'clsx';
import { AiOutlineCopy, AiOutlineUnorderedList } from 'react-icons/ai';
import { useTranslation } from '@/hooks/useTranslation';

interface ChapterCopyControlsProps {
  disabled: boolean;
  copying: boolean;
  includePrompt: boolean;
  promptName?: string;
  open: boolean;
  compact?: boolean;
  onCopy: () => void;
  onTogglePanel: () => void;
  onTogglePrompt: (enabled: boolean) => void;
}

/** The primary action is deliberately independent of the chapter selection. */
const ChapterCopyControls = ({
  disabled,
  copying,
  includePrompt,
  promptName,
  open,
  compact = false,
  onCopy,
  onTogglePanel,
  onTogglePrompt,
}: ChapterCopyControlsProps) => {
  const _ = useTranslation();
  return (
    <div
      className={clsx(
        'shrink-0',
        compact
          ? 'bg-base-100 eink-bordered rounded-lg border border-base-300/70 p-1 shadow-sm'
          : 'border-base-300/50 eink:border-base-content border-t px-2.5 py-2',
      )}
    >
      <div className='flex items-center gap-1.5'>
        <button
          type='button'
          className='btn btn-contrast btn-sm min-w-0 flex-1 gap-1.5'
          disabled={disabled || copying}
          onClick={onCopy}
          title={includePrompt ? _('复制本章（含提示词）') : _('复制本章')}
        >
          <AiOutlineCopy size={16} className='shrink-0' />
          {copying ? _('正在复制…') : _('复制本章')}
        </button>
        <button
          type='button'
          className={clsx('btn btn-ghost btn-sm shrink-0 gap-1 px-2', open && 'bg-base-300')}
          title={_('批量复制与设置')}
          aria-label={_('批量复制与设置')}
          aria-expanded={open}
          onClick={onTogglePanel}
        >
          <AiOutlineUnorderedList size={16} />
          {!compact && _('批量')}
        </button>
      </div>
      {!compact && (
        <label className='mt-1.5 flex min-w-0 cursor-pointer items-center gap-2 text-xs'>
          <input
            type='checkbox'
            className='checkbox checkbox-primary checkbox-xs shrink-0'
            checked={includePrompt}
            onChange={(event) => onTogglePrompt(event.target.checked)}
          />
          <span className='shrink-0'>{_('添加提示词')}</span>
          {includePrompt && (
            <span className='text-base-content/60 min-w-0 truncate' title={promptName}>
              {promptName || _('请先新建提示词')}
            </span>
          )}
        </label>
      )}
    </div>
  );
};

export default ChapterCopyControls;
