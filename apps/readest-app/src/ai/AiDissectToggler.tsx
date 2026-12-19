import React, { useCallback } from 'react';
import { AiOutlineCopy } from 'react-icons/ai';

import { useEnv } from '@/context/EnvContext';
import { useReaderStore } from '@/store/readerStore';
import { useSidebarStore } from '@/store/sidebarStore';
import { useAiDissectStore } from '@/ai/aiDissectStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useResponsiveSize } from '@/hooks/useResponsiveSize';
import Button from '@/components/Button';

interface AiDissectTogglerProps {
  bookKey: string;
}

const AiDissectToggler: React.FC<AiDissectTogglerProps> = ({ bookKey }) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { setHoveredBookKey } = useReaderStore();
  const {
    sideBarBookKey,
    setSideBarBookKey,
    isSideBarVisible,
    setSideBarVisible,
    setSearchBarVisible,
  } = useSidebarStore();
  const { isAiPanelVisible, aiPanelBookKey, setAiPanelBookKey, setAiPanelVisible } =
    useAiDissectStore();
  const iconSize18 = useResponsiveSize(18);

  const isActive = aiPanelBookKey === bookKey && isAiPanelVisible && isSideBarVisible;

  const handleToggle = useCallback(() => {
    if (appService?.isMobile) setHoveredBookKey('');
    if (isActive) {
      setAiPanelVisible(false);
    } else {
      if (sideBarBookKey !== bookKey) setSideBarBookKey(bookKey);
      setSideBarVisible(true);
      setSearchBarVisible(false);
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
    setSideBarVisible,
    setSearchBarVisible,
  ]);

  return (
    <Button
      icon={
        <AiOutlineCopy
          size={iconSize18}
          className={isActive ? 'text-primary' : 'text-base-content'}
        />
      }
      onClick={handleToggle}
      label={_('章节复制')}
    />
  );
};

export default AiDissectToggler;
