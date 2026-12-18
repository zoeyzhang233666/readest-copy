import React, { useCallback } from 'react';
import { BsMagic } from 'react-icons/bs';

import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useSidebarStore } from '@/store/sidebarStore';
import { useAiDissectStore } from '@/ai/aiDissectStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useResponsiveSize } from '@/hooks/useResponsiveSize';
import useShortcuts from '@/hooks/useShortcuts';
import Button from '@/components/Button';

interface AiDissectTogglerProps {
  bookKey: string;
}

const AiDissectToggler: React.FC<AiDissectTogglerProps> = ({ bookKey }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { setHoveredBookKey } = useReaderStore();
  const { sideBarBookKey, setSideBarBookKey } = useSidebarStore();
  const { isAiPanelVisible, aiPanelBookKey, setAiPanelBookKey, setAiPanelVisible } =
    useAiDissectStore();
  const iconSize18 = useResponsiveSize(18);

  const isActive = aiPanelBookKey === bookKey && isAiPanelVisible;

  const handleToggle = useCallback(() => {
    if (appService?.isMobile) setHoveredBookKey('');
    if (isActive) {
      setAiPanelVisible(false);
    } else {
      if (sideBarBookKey !== bookKey) setSideBarBookKey(bookKey);
      setAiPanelBookKey(bookKey);
      setAiPanelVisible(true);
    }
  }, [
    appService?.isMobile,
    isActive,
    setHoveredBookKey,
    sideBarBookKey,
    bookKey,
    setSideBarBookKey,
    setAiPanelBookKey,
    setAiPanelVisible,
  ]);

  useShortcuts(
    {
      onToggleAiDissect: () => {
        handleToggle();
        return true;
      },
    },
    [handleToggle],
  );

  return (
    <Button
      icon={
        <BsMagic size={iconSize18} className={isActive ? 'text-primary' : 'text-base-content'} />
      }
      onClick={handleToggle}
      label={_('AI 拆书')}
    />
  );
};

export default AiDissectToggler;
