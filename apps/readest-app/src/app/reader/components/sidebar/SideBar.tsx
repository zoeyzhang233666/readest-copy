import clsx from 'clsx';
import { useCallback, useEffect, useState } from 'react';
import { useMediaQuery } from 'react-responsive';

import { useSettingsStore } from '@/store/settingsStore';
import { useBookData, useBookConfig } from '@/store/bookDataStore';
import { useReaderStore } from '@/store/readerStore';
import { useSidebarStore } from '@/store/sidebarStore';
import { useTranslation } from '@/hooks/useTranslation';
import { eventDispatcher } from '@/utils/event';
import { getBookDirFromLanguage } from '@/utils/book';
import { getDirFromUILanguage } from '@/utils/rtl';
import { getPanelHorizontalInsetStyle, getPanelTopInset } from '@/utils/insets';
import { useEnv } from '@/context/EnvContext';
import { useSwipeToDismiss } from '@/hooks/useSwipeToDismiss';
import { usePanelResize } from '@/hooks/usePanelResize';
import { useThemeStore } from '@/store/themeStore';
import { Overlay } from '@/components/Overlay';
import useShortcuts from '@/hooks/useShortcuts';
import { useAiDissectStore } from '@/ai/aiDissectStore';
import { useAiDissect } from '@/ai/useAiDissect';
import AiDissectPanel from '@/ai/AiDissectPanel';
import ChapterCopyControls from '@/ai/ChapterCopyControls';
import SidebarHeader from './Header';
import SidebarContent from './Content';
import BookCard from './BookCard';
import useSidebar from '../../hooks/useSidebar';
import SearchBar from './SearchBar';
import SearchResults from './SearchResults';

const MIN_SIDEBAR_WIDTH = 0.05;
const MAX_SIDEBAR_WIDTH = 0.45;

// The screen's orientation, not the viewport's: Android's on-screen keyboard
// can shorten a portrait phone's viewport until it is wider than tall.
const isLandscapeScreen = () =>
  screen.orientation
    ? screen.orientation.type.startsWith('landscape')
    : window.innerWidth > window.innerHeight;

const SideBar = ({}) => {
  const _ = useTranslation();
  const { appService } = useEnv();
  const { settings } = useSettingsStore();
  const { updateAppTheme, safeAreaInsets, systemUIVisible, statusBarHeight, isIPhoneDuo } =
    useThemeStore();
  const { sideBarBookKey, setSideBarBookKey, getSearchNavState, setSearchTerm, clearSearch } =
    useSidebarStore();
  const { isSearchBarVisible, setSearchBarVisible } = useSidebarStore();
  const searchNavState = sideBarBookKey ? getSearchNavState(sideBarBookKey) : null;
  const { searchResults = null, searchTerm = '' } = searchNavState || {};
  const { getView, getViewSettings } = useReaderStore();
  const isMobile = window.innerWidth < 640;
  const [isFullHeightInMobile, setIsFullHeightInMobile] = useState(isMobile);
  // A phone in landscape leaves the TOC little height, so the book card gives
  // way and the Book Menu offers Book Details instead (#8351).
  const isShortHeight = useMediaQuery({ maxHeight: 639 });
  const [landscapeScreen, setLandscapeScreen] = useState(isLandscapeScreen);
  const isShortWindow = isShortHeight && landscapeScreen;
  const {
    sideBarWidth,
    isSideBarPinned,
    isSideBarVisible,
    getSideBarWidth,
    setSideBarVisible,
    handleSideBarResize,
    handleSideBarTogglePin,
  } = useSidebar(
    settings.globalReadSettings.sideBarWidth,
    isMobile ? false : settings.globalReadSettings.isSideBarPinned,
  );

  const { isAiPanelVisible, aiPanelBookKey, setAiPanelVisible, setAiPanelBookKey } =
    useAiDissectStore();
  const copyPanelOpen = isSideBarVisible && isAiPanelVisible && aiPanelBookKey === sideBarBookKey;
  const copy = useAiDissect(sideBarBookKey, copyPanelOpen);
  const { actions: copyActions, state: copyState, currentPrompt } = copy;

  const closeCopyPanel = useCallback(() => {
    setAiPanelVisible(false);
  }, [setAiPanelVisible]);

  const toggleCopyPanel = useCallback(() => {
    if (!sideBarBookKey) return false;
    if (copyPanelOpen) {
      closeCopyPanel();
    } else {
      setSideBarVisible(true);
      setSearchBarVisible(false);
      setAiPanelBookKey(sideBarBookKey);
      setAiPanelVisible(true);
    }
    return true;
  }, [
    sideBarBookKey,
    copyPanelOpen,
    closeCopyPanel,
    setSideBarVisible,
    setSearchBarVisible,
    setAiPanelBookKey,
    setAiPanelVisible,
  ]);

  const onSearchEvent = async (event: CustomEvent) => {
    const { term, bookKey } = event.detail;
    setSideBarVisible(true);
    setSideBarBookKey(bookKey);
    setSearchBarVisible(true);
    setAiPanelVisible(false);
    if (term !== undefined && term !== null) {
      setSearchTerm(bookKey, term);
    }
  };

  const onNavigateEvent = async () => {
    const { isSideBarPinned } = useSidebarStore.getState();
    if (!isSideBarPinned) {
      setSideBarVisible(false);
    }
  };

  const {
    panelRef: sidebarRef,
    overlayRef,
    panelHeight: sidebarHeight,
    handleVerticalDragStart,
  } = useSwipeToDismiss(
    () => {
      setSideBarVisible(false);
      setIsFullHeightInMobile(isMobile);
    },
    (data) => setIsFullHeightInMobile(data.clientY < 44),
  );

  const isEink =
    (sideBarBookKey ? getViewSettings(sideBarBookKey)?.isEink : undefined) ??
    settings.globalViewSettings?.isEink;

  useEffect(() => {
    if (isSideBarVisible) updateAppTheme(isEink ? 'base-100' : 'base-200');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSideBarVisible, isEink]);

  // Only a visibility change resets the color: an e-ink change while hidden
  // must not repaint over an open notebook.
  useEffect(() => {
    if (isSideBarVisible) {
      overlayRef.current = document.querySelector('.overlay') as HTMLDivElement | null;
    } else {
      updateAppTheme('base-100');
      overlayRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSideBarVisible]);

  // A small phone stays under 640 px tall both ways, so a rotation changes
  // only the orientation.
  useEffect(() => {
    const update = () => setLandscapeScreen(isLandscapeScreen());
    screen.orientation?.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      screen.orientation?.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    eventDispatcher.on('search-term', onSearchEvent);
    eventDispatcher.on('navigate', onNavigateEvent);
    return () => {
      eventDispatcher.off('search-term', onSearchEvent);
      eventDispatcher.off('navigate', onNavigateEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { handleResizeStart: handleHorizontalDragStart, handleResizeKeyDown: handleDragKeyDown } =
    usePanelResize({
      side: 'start',
      minWidth: MIN_SIDEBAR_WIDTH,
      maxWidth: MAX_SIDEBAR_WIDTH,
      getWidth: getSideBarWidth,
      onResize: handleSideBarResize,
    });

  const handleClickOverlay = () => {
    setSideBarVisible(false);
  };

  const handleToggleSearchBar = () => {
    if (isSearchBarVisible) {
      handleHideSearchBar();
    } else {
      closeCopyPanel();
      setSearchBarVisible(true);
    }
  };

  const handleShowSearchBar = useCallback(() => {
    setTimeout(() => {
      setSideBarVisible(true);
      setSearchBarVisible(true);
      // The iframe-forwarded keydown path is consumed by the first listener
      // whose action returns anything other than false, so the book-level
      // shortcut's own null-term 'search-term' dispatch may never run. Emit
      // it here as well: the event is idempotent, and SearchBar depends on it
      // to focus and select the existing term on a repeated Ctrl+F.
      eventDispatcher.dispatch('search-term', {
        term: null,
        bookKey: useSidebarStore.getState().sideBarBookKey,
      });
    }, 100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleHideSearchBar = useCallback(() => {
    setSearchBarVisible(false);
    setTimeout(() => {
      if (sideBarBookKey) clearSearch(sideBarBookKey);
    }, 100);
    getView(sideBarBookKey)?.clearSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sideBarBookKey, clearSearch]);

  // On mobile, dismissing the sidebar closes a search bar with nothing typed,
  // so the next open starts on the TOC rather than on an empty search bar.
  useEffect(() => {
    if (!(appService?.isMobile || isMobile) || isSideBarVisible || !isSearchBarVisible) return;
    if (!sideBarBookKey || getSearchNavState(sideBarBookKey).searchTerm) return;
    handleHideSearchBar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSideBarVisible]);

  const handleHideSideBar = useCallback(() => {
    if (isSearchBarVisible) {
      handleHideSearchBar();
      return true;
    }
    if (copyPanelOpen) {
      closeCopyPanel();
      return true;
    }
    if (!isSideBarVisible) return false;
    if (isSideBarPinned) return false;
    setSideBarVisible(false);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sideBarBookKey,
    isSearchBarVisible,
    isSideBarPinned,
    isSideBarVisible,
    copyPanelOpen,
    closeCopyPanel,
  ]);

  useShortcuts(
    {
      onShowSearchBar: handleShowSearchBar,
      onEscape: handleHideSideBar,
      onToggleAiDissect: toggleCopyPanel,
      onAiCopyCurrentChapter: () => {
        if (!sideBarBookKey) return false;
        void copyActions.copyCurrentChapter();
        return true;
      },
      onAiCopySelectedChapters: () => {
        if (!copyPanelOpen) return false;
        void copyActions.copySelected();
        return true;
      },
      onAiCopyAndNextBatch: () => {
        if (!copyPanelOpen) return false;
        void copyActions.goNextBatchAndCopy();
        return true;
      },
      onAiPreviousBatch: () => {
        if (!copyPanelOpen) return false;
        copyActions.goPrevBatch();
        return true;
      },
      onAiNextBatch: () => {
        if (!copyPanelOpen) return false;
        copyActions.goNextBatch();
        return true;
      },
    },
    [handleHideSideBar, toggleCopyPanel, copyActions, copyPanelOpen, sideBarBookKey],
  );

  const handleSearchResultClick = (cfi: string) => {
    onNavigateEvent();
    getView(sideBarBookKey)?.goTo(cfi, { focus: true, step: 'search' });
  };

  const bookData = useBookData(sideBarBookKey);
  const bookConfig = useBookConfig(sideBarBookKey);
  if (!sideBarBookKey) return null;

  const viewSettings = getViewSettings(sideBarBookKey);
  if (!bookData || !bookData.book || !bookData.bookDoc) {
    return null;
  }
  const { book, bookDoc } = bookData;
  const languageDir = getBookDirFromLanguage(bookDoc.metadata.language);
  // The panel takes the book's `dir`, but its screen edge follows the UI: the
  // left, or the right in an RTL UI.
  const uiRtl = getDirFromUILanguage() === 'rtl';
  // On the annotations tab the header search icon drives the annotation
  // search in the toolbar instead of the in-book text search.
  const isAnnotationsTab = bookConfig?.viewSettings?.sideBarTab === 'annotations';

  const copyControls = (compact = false) => (
    <ChapterCopyControls
      compact={compact}
      disabled={copyState.loading || !!copyState.error || copyState.chapters.length === 0}
      copying={copyState.copying}
      includePrompt={copyState.includePrompt}
      promptName={currentPrompt?.name}
      open={copyPanelOpen}
      onCopy={() => void copyActions.copyCurrentChapter()}
      onTogglePanel={toggleCopyPanel}
      onTogglePrompt={(enabled) => {
        copyActions.setIncludePrompt(enabled);
        if (enabled && !currentPrompt && !copyPanelOpen) toggleCopyPanel();
      }}
    />
  );

  return isSideBarVisible ? (
    <>
      {!isSideBarPinned && (
        <Overlay
          className={clsx('z-[45]', viewSettings?.isEink ? '' : 'bg-black/50 sm:bg-black/20')}
          onDismiss={handleClickOverlay}
        />
      )}
      <div
        ref={sidebarRef}
        className={clsx(
          'sidebar-container flex min-w-60 select-none flex-col',
          'full-height transition-[padding-top] duration-300',
          viewSettings?.isEink ? 'bg-base-100' : 'bg-base-200',
          appService?.hasRoundedWindow &&
            (uiRtl
              ? 'rounded-window-top-right rounded-window-bottom-right'
              : 'rounded-window-top-left rounded-window-bottom-left'),
          isSideBarPinned ? 'z-20' : 'z-[45] shadow-2xl',
          // Physical edge: the rule faces the page whatever the book's `dir`.
          viewSettings?.isEink && clsx('border-base-content', uiRtl ? 'border-l' : 'border-r'),
        )}
        role='navigation'
        aria-label={_('Sidebar')}
        dir={viewSettings?.rtl && languageDir === 'rtl' ? 'rtl' : 'ltr'}
        style={{
          width: isMobile ? '100%' : `${sideBarWidth}`,
          maxWidth: isMobile ? '100%' : `${MAX_SIDEBAR_WIDTH * 100}%`,
          position: isMobile ? 'fixed' : isSideBarPinned ? 'relative' : 'absolute',
          paddingTop: `${getPanelTopInset({
            isMobile,
            isFullHeightInMobile,
            systemUIVisible,
            statusBarHeight,
            safeAreaInsets,
          })}px`,
          // iPhone Duo's status-bar strip reports as a large left/right inset
          // (#6307). A side panel is only padded on its screen edge.
          ...getPanelHorizontalInsetStyle(
            safeAreaInsets,
            isIPhoneDuo,
            isMobile,
            uiRtl ? 'right' : 'left',
          ),
        }}
      >
        <style jsx>{`
          @media (max-width: 640px) {
            .sidebar-container {
              border-top-left-radius: 16px;
              border-top-right-radius: 16px;
            }
            .overlay {
              transition: opacity 0.3s ease-in-out;
            }
          }
        `}</style>
        <div
          className={clsx(
            'drag-bar absolute top-0 h-full w-0.5 cursor-col-resize bg-transparent p-1',
            uiRtl ? '-left-2' : '-right-2',
            isMobile && 'hidden',
          )}
          role='slider'
          tabIndex={0}
          aria-label={_('Resize Sidebar')}
          aria-orientation='horizontal'
          aria-valuenow={parseFloat(sideBarWidth)}
          onMouseDown={handleHorizontalDragStart}
          onTouchStart={handleHorizontalDragStart}
          onKeyDown={handleDragKeyDown}
        ></div>
        <div className='shrink-0'>
          {isMobile && (
            <div
              role='slider'
              tabIndex={0}
              aria-label={_('Resize Sidebar')}
              aria-orientation='vertical'
              aria-valuenow={sidebarHeight.current}
              className='drag-handle flex h-6 max-h-6 min-h-6 w-full cursor-row-resize items-center justify-center'
              onMouseDown={handleVerticalDragStart}
              onTouchStart={handleVerticalDragStart}
            >
              <div className='bg-base-content/50 h-1 w-10 rounded-full'></div>
            </div>
          )}
          <SidebarHeader
            bookKey={sideBarBookKey!}
            isPinned={isSideBarPinned}
            isSearchBarVisible={isSearchBarVisible}
            showBookDetails={isShortWindow}
            onClose={() => setSideBarVisible(false)}
            onTogglePin={handleSideBarTogglePin}
            onToggleSearchBar={handleToggleSearchBar}
          />
          <div
            className={clsx('search-bar', {
              'search-bar-visible': isSearchBarVisible && !isAnnotationsTab,
            })}
          >
            <SearchBar
              isVisible={isSearchBarVisible && !isAnnotationsTab}
              bookKey={sideBarBookKey!}
              onHideSearchBar={handleHideSearchBar}
            />
          </div>
          {!isShortWindow && (
            <div className='border-base-300/50 eink:border-base-content border-b px-3'>
              <BookCard book={book} />
            </div>
          )}
        </div>
        {isSearchBarVisible && !isAnnotationsTab && searchResults && searchTerm ? (
          <>
            <SearchResults
              bookKey={sideBarBookKey!}
              results={searchResults}
              onSelectResult={handleSearchResultClick}
            />
            {copyControls()}
          </>
        ) : (
          <SidebarContent
            bookDoc={bookDoc}
            sideBarBookKey={sideBarBookKey!}
            copyControls={copyControls()}
            copyPanel={
              copyPanelOpen ? (
                <AiDissectPanel key={sideBarBookKey} controller={copy} onClose={closeCopyPanel} />
              ) : undefined
            }
            onCloseCopyPanel={closeCopyPanel}
          />
        )}
      </div>
    </>
  ) : !isMobile && !appService?.isMobile ? (
    // The desktop quick action stays accessible even when reader chrome is hidden.
    <div className='fixed bottom-16 start-2 z-30' dir={uiRtl ? 'rtl' : 'ltr'}>
      {copyControls(true)}
    </div>
  ) : null;
};

export default SideBar;
