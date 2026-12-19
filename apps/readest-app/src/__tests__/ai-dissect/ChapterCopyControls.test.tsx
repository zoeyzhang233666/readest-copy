// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ChapterCopyControls from '@/ai/ChapterCopyControls';

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));

afterEach(cleanup);

describe('always available chapter-copy controls', () => {
  it.each([false, true])('copies the current chapter directly (compact=%s)', (compact) => {
    const copy = vi.fn();
    const togglePanel = vi.fn();
    render(
      <ChapterCopyControls
        disabled={false}
        copying={false}
        includePrompt={false}
        compact={compact}
        open={false}
        onCopy={copy}
        onTogglePanel={togglePanel}
        onTogglePrompt={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '复制本章' }));
    expect(copy).toHaveBeenCalledOnce();
    expect(togglePanel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '批量复制与设置' }));
    expect(togglePanel).toHaveBeenCalledOnce();
    expect(copy).toHaveBeenCalledOnce();
  });

  it('changes the prompt preference without copying or opening the batch panel', () => {
    const toggle = vi.fn();
    const copy = vi.fn();
    const panel = vi.fn();
    render(
      <ChapterCopyControls
        disabled={false}
        copying={false}
        includePrompt={false}
        open={false}
        onCopy={copy}
        onTogglePanel={panel}
        onTogglePrompt={toggle}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: '添加提示词' }));
    expect(toggle).toHaveBeenCalledWith(true);
    expect(copy).not.toHaveBeenCalled();
    expect(panel).not.toHaveBeenCalled();
  });
});
