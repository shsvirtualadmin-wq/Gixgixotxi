import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GifRenderer } from '@/components/crew/GifRenderer';
import type { CrewGifPayload } from '@/services/boardlyCrewService';
import {
  BUILT_IN_STICKER_PACKS,
  EMOJI_CATEGORIES,
  MAX_RECENT_ITEMS,
  MAX_STICKER_UPLOAD_BYTES,
  TRENDING_GIF_LIBRARY,
  deleteUserStickerRecord,
  exportCroppedStickerWebP,
  fetchUserStickers,
  fileToBase64String,
  findBuiltInGifByUrl,
  getRecentEmojis,
  recordRecentEmoji,
  reportLibraryMediaItem,
  saveUserStickerRecord,
  updateUserStickerRecord,
  type BuiltInStickerItem,
  type ChatMessageMedia,
  type LibraryGifItem,
  type UserStickerItem,
  type UserStickerSource,
} from '@/services/userStickersService';
import { MediaLongPressSheet, type PickerLongPressTarget } from './MediaLongPressSheet';

export type PickerTab = 'emoji' | 'gif' | 'sticker';

interface ChatMediaPickerProps {
  open: boolean;
  isPlus: boolean;
  initialTab?: PickerTab;
  onClose: () => void;
  onInsertEmoji: (emoji: string) => void;
  onBackspaceEmoji: () => void;
  onSendMedia: (media: ChatMessageMedia) => void;
  onRequireUpgrade: () => void;
  onOpenGifStudio?: (mode?: 'make' | 'draw' | 'mine') => void;
  onToast?: (msg: string) => void;
  /** External user items refresh token (incremented after saving via GifStudioSheet or chat Save) */
  refreshSignal?: number;
}

function makeLongPressHandlers(onLongPress: () => void, onTap: () => void) {
  let timer: number | null = null;
  let fired = false;
  let startX = 0;
  let startY = 0;

  const clear = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button === 2) return;
      fired = false;
      startX = e.clientX;
      startY = e.clientY;
      clear();
      timer = window.setTimeout(() => {
        fired = true;
        onLongPress();
      }, 420);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (timer === null) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
        clear();
      }
    },
    onPointerUp: () => {
      clear();
    },
    onPointerCancel: () => {
      clear();
    },
    onClick: (e: React.MouseEvent) => {
      if (fired) {
        e.preventDefault();
        e.stopPropagation();
        fired = false;
        return;
      }
      onTap();
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      clear();
      onLongPress();
    },
  };
}

export const ChatMediaPicker: React.FC<ChatMediaPickerProps> = ({
  open,
  isPlus,
  initialTab = 'emoji',
  onClose,
  onInsertEmoji,
  onBackspaceEmoji,
  onSendMedia,
  onRequireUpgrade,
  onOpenGifStudio,
  onToast,
  refreshSignal = 0,
}) => {
  const [activeTab, setActiveTab] = useState<PickerTab>(initialTab);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Emoji state
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => getRecentEmojis());
  const [activeEmojiCat, setActiveEmojiCat] = useState<string>('recent');

  // GIF & Sticker sub-views via bottom bar
  const [gifSection, setGifSection] = useState<'trending' | 'recent' | 'favorites' | 'mine'>('trending');
  const [stickerSection, setStickerSection] = useState<string>('all');

  // Owner items from /api/stickers (includes user's created items even if PLUS expired!)
  const [userItems, setUserItems] = useState<UserStickerItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);

  // Long-press preview sheet
  const [lpTarget, setLpTarget] = useState<PickerLongPressTarget | null>(null);

  // Create Sticker modal state (PLUS-only)
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [creatorImgSrc, setCreatorImgSrc] = useState<string | null>(null);
  const [creatorName, setCreatorName] = useState('');
  const [creatorZoom, setCreatorZoom] = useState(1);
  const [creatorOffsetX, setCreatorOffsetX] = useState(0);
  const [creatorOffsetY, setCreatorOffsetY] = useState(0);
  const [creatorRemoveBg, setCreatorRemoveBg] = useState(false);
  const [creatorBusy, setCreatorBusy] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const gifUploadInputRef = useRef<HTMLInputElement | null>(null);
  const stickerImgInputRef = useRef<HTMLInputElement | null>(null);

  // Sync user stickers/GIFs when picker opens or refreshSignal changes
  const reloadUserItems = useCallback(async () => {
    setLoadingItems(true);
    try {
      const res = await fetchUserStickers();
      setUserItems(res.items);
    } catch {
      // Offline / unauthenticated fallback keeps current state
    } finally {
      setLoadingItems(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void reloadUserItems();
  }, [open, refreshSignal, reloadUserItems]);

  // Clear search query when switching tabs so search is strictly scoped to active tab
  const switchTab = useCallback((next: PickerTab) => {
    setActiveTab(next);
    setSearchQuery('');
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  }, []);

  // Derived lists (instant optimistic updates)
  const favoriteUrlSet = useMemo(() => {
    const s = new Set<string>();
    for (const item of userItems) {
      if (item.is_favorite && item.url) s.add(`${item.type}:${item.url}`);
    }
    return s;
  }, [userItems]);

  const userItemByKey = useMemo(() => {
    const m = new Map<string, UserStickerItem>();
    for (const item of userItems) {
      m.set(`${item.type}:${item.url}`, item);
    }
    return m;
  }, [userItems]);

  const recentGifs = useMemo(
    () =>
      userItems
        .filter((i) => i.type === 'gif' && i.last_used_at > 0)
        .sort((a, b) => b.last_used_at - a.last_used_at)
        .slice(0, MAX_RECENT_ITEMS),
    [userItems]
  );

  const favoriteGifs = useMemo(
    () =>
      userItems
        .filter((i) => i.type === 'gif' && i.is_favorite)
        .sort((a, b) => b.created_at - a.created_at),
    [userItems]
  );

  const myOwnGifs = useMemo(
    () =>
      userItems
        .filter(
          (i) =>
            i.type === 'gif' &&
            (i.source === 'uploaded' || i.source === 'made' || i.source === 'drawn' || i.source === 'saved')
        )
        .sort((a, b) => b.created_at - a.created_at),
    [userItems]
  );

  const recentStickers = useMemo(
    () =>
      userItems
        .filter((i) => i.type === 'sticker' && i.last_used_at > 0)
        .sort((a, b) => b.last_used_at - a.last_used_at)
        .slice(0, MAX_RECENT_ITEMS),
    [userItems]
  );

  const favoriteStickers = useMemo(
    () =>
      userItems
        .filter((i) => i.type === 'sticker' && i.is_favorite)
        .sort((a, b) => b.created_at - a.created_at),
    [userItems]
  );

  const myOwnStickers = useMemo(
    () =>
      userItems
        .filter(
          (i) =>
            i.type === 'sticker' &&
            (i.source === 'uploaded' || i.source === 'made' || i.source === 'drawn' || i.source === 'saved')
        )
        .sort((a, b) => b.created_at - a.created_at),
    [userItems]
  );

  // Optimistic record usage (keeps Recent-30 instant)
  const recordItemUsed = useCallback(
    async (params: {
      type: 'gif' | 'sticker';
      source: UserStickerSource;
      url: string;
      name: string;
      payload?: CrewGifPayload | null;
      existingId?: string;
    }) => {
      const now = Date.now();
      const key = `${params.type}:${params.url}`;
      const existing = params.existingId
        ? userItems.find((x) => x.id === params.existingId)
        : userItemByKey.get(key);

      if (existing) {
        setUserItems((prev) =>
          prev.map((x) => (x.id === existing.id ? { ...x, last_used_at: now } : x))
        );
        try {
          const updated = await updateUserStickerRecord(existing.id, { markUsed: true });
          setUserItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        } catch {
          // keep optimistic timestamp
        }
      } else {
        const tempId = `tmp_${now}_${Math.random().toString(36).slice(2, 6)}`;
        const optimistic: UserStickerItem = {
          id: tempId,
          user_id: '',
          type: params.type,
          source: params.source === 'library' ? 'library' : 'saved',
          url: params.url,
          name: params.name,
          payload: params.payload || null,
          is_favorite: false,
          last_used_at: now,
          created_at: now,
        };
        setUserItems((prev) => [optimistic, ...prev]);
        try {
          const saved = await saveUserStickerRecord({
            type: params.type,
            source: params.source === 'library' ? 'library' : 'saved',
            url: params.url,
            name: params.name,
            payload: params.payload || null,
            markUsed: true,
          });
          setUserItems((prev) => {
            const withoutTemp = prev.filter((x) => x.id !== tempId && x.id !== saved.id);
            return [saved, ...withoutTemp];
          });
        } catch {
          // Non-fatal
        }
      }
    },
    [userItems, userItemByKey]
  );

  // Send GIF helper
  const handleSendGifItem = useCallback(
    (item: {
      id: string;
      url: string;
      name: string;
      source: UserStickerSource;
      gif?: CrewGifPayload | null;
      existingUserId?: string;
    }) => {
      const resolvedGif =
        item.gif ||
        findBuiltInGifByUrl(item.url)?.gif ||
        ({
          id: item.id,
          kind: 'file',
          url: item.url,
          name: item.name,
        } as CrewGifPayload);

      onSendMedia({
        kind: 'gif',
        url: item.url,
        name: item.name,
        source: item.source,
        stickerId: item.existingUserId || item.id,
        gif: resolvedGif,
      });

      void recordItemUsed({
        type: 'gif',
        source: item.source,
        url: item.url,
        name: item.name,
        payload: resolvedGif,
        existingId: item.existingUserId,
      });
    },
    [onSendMedia, recordItemUsed]
  );

  // Send Sticker helper
  const handleSendStickerItem = useCallback(
    (item: {
      id: string;
      url: string;
      name: string;
      source: UserStickerSource;
      existingUserId?: string;
    }) => {
      onSendMedia({
        kind: 'sticker',
        url: item.url,
        name: item.name,
        source: item.source,
        stickerId: item.existingUserId || item.id,
      });

      void recordItemUsed({
        type: 'sticker',
        source: item.source,
        url: item.url,
        name: item.name,
        existingId: item.existingUserId,
      });
    },
    [onSendMedia, recordItemUsed]
  );

  // Long-press: Toggle favorite (instant optimistic update)
  const handleToggleFavorite = useCallback(
    async (target: PickerLongPressTarget) => {
      const key = `${target.type}:${target.url}`;
      const existing = userItemByKey.get(key) || userItems.find((x) => x.id === target.id);
      const nextFav = !target.isFavorite;

      if (existing) {
        setUserItems((prev) =>
          prev.map((x) => (x.id === existing.id ? { ...x, is_favorite: nextFav } : x))
        );
        try {
          const updated = await updateUserStickerRecord(existing.id, { is_favorite: nextFav });
          setUserItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
          onToast?.(nextFav ? 'Added to favorites' : 'Removed from favorites');
        } catch (err: any) {
          onToast?.(err?.message || 'Could not update favorite');
        }
      } else {
        const now = Date.now();
        const tempId = `tmp_fav_${now}`;
        const optimistic: UserStickerItem = {
          id: tempId,
          user_id: '',
          type: target.type,
          source: target.source === 'library' ? 'library' : 'saved',
          url: target.url,
          name: target.name,
          payload: target.gif || null,
          is_favorite: nextFav,
          last_used_at: 0,
          created_at: now,
        };
        setUserItems((prev) => [optimistic, ...prev]);
        try {
          const saved = await saveUserStickerRecord({
            type: target.type,
            source: target.source === 'library' ? 'library' : 'saved',
            url: target.url,
            name: target.name,
            payload: target.gif || null,
            is_favorite: nextFav,
            markUsed: false,
          });
          setUserItems((prev) => [
            saved,
            ...prev.filter((x) => x.id !== tempId && x.id !== saved.id),
          ]);
          onToast?.(nextFav ? 'Added to favorites' : 'Removed from favorites');
        } catch (err: any) {
          setUserItems((prev) => prev.filter((x) => x.id !== tempId));
          onToast?.(err?.message || 'Could not update favorite');
        }
      }
    },
    [userItems, userItemByKey, onToast]
  );

  // Long-press: Remove from my stickers/GIFs
  const handleRemoveUserItem = useCallback(
    async (target: PickerLongPressTarget) => {
      const key = `${target.type}:${target.url}`;
      const existing = userItems.find((x) => x.id === target.id) || userItemByKey.get(key);
      if (!existing) return;
      const backup = existing;
      setUserItems((prev) => prev.filter((x) => x.id !== existing.id));
      try {
        await deleteUserStickerRecord(existing.id);
        onToast?.('Removed from your stickers');
      } catch (err: any) {
        setUserItems((prev) => [backup, ...prev]);
        onToast?.(err?.message || 'Could not remove item');
      }
    },
    [userItems, userItemByKey, onToast]
  );

  // Long-press: Report library item
  const handleReportLibraryItem = useCallback(
    async (target: PickerLongPressTarget) => {
      try {
        await reportLibraryMediaItem({
          itemId: target.id,
          type: target.type,
          reason: 'reported_from_picker',
        });
        onToast?.('Reported for review');
      } catch {
        onToast?.('Reported for review');
      }
    },
    [onToast]
  );

  // PLUS-gated Upload GIF directly from GIF tab
  const handleGifFilePicked = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!isPlus) {
        onRequireUpgrade();
        return;
      }
      if (file.size > MAX_STICKER_UPLOAD_BYTES) {
        onToast?.('File exceeds the 5 MB limit.');
        return;
      }
      try {
        const dataBase64 = await fileToBase64String(file);
        const saved = await saveUserStickerRecord({
          type: 'gif',
          source: 'uploaded',
          name: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Custom GIF',
          dataBase64,
          mimeType: file.type || 'image/gif',
          markUsed: true,
        });
        setUserItems((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
        onToast?.('GIF uploaded to your library');
        setGifSection('mine');
      } catch (err: any) {
        if (err?.code === 'PLUS_REQUIRED' || err?.status === 403) {
          onRequireUpgrade();
          return;
        }
        onToast?.(err?.message || 'Could not upload GIF');
      }
    },
    [isPlus, onRequireUpgrade, onToast]
  );

  // PLUS-gated Create Sticker: pick image -> open square cropper
  const handleStickerImagePicked = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!isPlus) {
        onRequireUpgrade();
        return;
      }
      if (file.size > MAX_STICKER_UPLOAD_BYTES) {
        onToast?.('Pick an image under 5 MB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        setCreatorImgSrc(String(reader.result || ''));
        setCreatorName(file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'My sticker');
        setCreatorZoom(1);
        setCreatorOffsetX(0);
        setCreatorOffsetY(0);
        setCreatorRemoveBg(false);
        setCreatorOpen(true);
      };
      reader.readAsDataURL(file);
    },
    [isPlus, onRequireUpgrade, onToast]
  );

  const handleSaveCreatedSticker = useCallback(async () => {
    if (!creatorImgSrc || creatorBusy) return;
    if (!isPlus) {
      setCreatorOpen(false);
      onRequireUpgrade();
      return;
    }
    setCreatorBusy(true);
    try {
      const exported = await exportCroppedStickerWebP({
        imageSrc: creatorImgSrc,
        zoom: creatorZoom,
        offsetX: creatorOffsetX,
        offsetY: creatorOffsetY,
        removeBg: creatorRemoveBg,
      });
      const saved = await saveUserStickerRecord({
        type: 'sticker',
        source: 'uploaded',
        name: creatorName.trim() || 'My sticker',
        dataBase64: exported.dataBase64,
        mimeType: exported.mimeType,
        markUsed: true,
      });
      setUserItems((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
      setCreatorOpen(false);
      setCreatorImgSrc(null);
      onToast?.('Sticker created');
    } catch (err: any) {
      if (err?.code === 'PLUS_REQUIRED' || err?.status === 403) {
        setCreatorOpen(false);
        onRequireUpgrade();
        return;
      }
      onToast?.(err?.message || 'Could not create sticker');
    } finally {
      setCreatorBusy(false);
    }
  }, [
    creatorImgSrc,
    creatorBusy,
    isPlus,
    creatorZoom,
    creatorOffsetX,
    creatorOffsetY,
    creatorRemoveBg,
    creatorName,
    onRequireUpgrade,
    onToast,
  ]);

  // Filtered search results (strictly active tab only)
  const q = searchQuery.trim().toLowerCase();

  const filteredEmojiCategories = useMemo(() => {
    if (!q) return EMOJI_CATEGORIES;
    return EMOJI_CATEGORIES.map((cat) => ({
      ...cat,
      emojis: cat.emojis.filter(
        (e) => e.name.toLowerCase().includes(q) || e.char.includes(q)
      ),
    })).filter((c) => c.emojis.length > 0);
  }, [q]);

  const filteredTrendingGifs = useMemo(() => {
    if (!q) return TRENDING_GIF_LIBRARY;
    return TRENDING_GIF_LIBRARY.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.tags.some((t) => t.toLowerCase().includes(q)) ||
        g.gif.text.toLowerCase().includes(q)
    );
  }, [q]);

  const filteredUserGifs = useMemo(() => {
    const base =
      gifSection === 'recent'
        ? recentGifs
        : gifSection === 'favorites'
        ? favoriteGifs
        : myOwnGifs;
    if (!q) return base;
    return base.filter((g) => g.name.toLowerCase().includes(q));
  }, [gifSection, recentGifs, favoriteGifs, myOwnGifs, q]);

  const filteredBuiltInPacks = useMemo(() => {
    if (!q) return BUILT_IN_STICKER_PACKS;
    return BUILT_IN_STICKER_PACKS.map((pack) => ({
      ...pack,
      stickers: pack.stickers.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.tags.some((t) => t.toLowerCase().includes(q)) ||
          pack.name.toLowerCase().includes(q)
      ),
    })).filter((p) => p.stickers.length > 0);
  }, [q]);

  const filteredMyStickers = useMemo(() => {
    if (!q) return myOwnStickers;
    return myOwnStickers.filter((s) => s.name.toLowerCase().includes(q));
  }, [myOwnStickers, q]);

  const filteredFavoriteStickers = useMemo(() => {
    if (!q) return favoriteStickers;
    return favoriteStickers.filter((s) => s.name.toLowerCase().includes(q));
  }, [favoriteStickers, q]);

  const scrollToSection = useCallback((sectionId: string) => {
    const el = bodyScrollRef.current?.querySelector(`[data-picker-sec="${sectionId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  if (!open) return null;

  return (
    <div className="msg-picker" role="region" aria-label="Emoji, GIF, and Sticker picker">
      {/* Top drag handle */}
      <button
        type="button"
        className="msg-picker-grab-btn"
        aria-label="Close picker"
        onClick={onClose}
      >
        <span className="msg-picker-grab" />
      </button>

      {/* Top Row: Search (left) | 3-Segment Switch (center) | Backspace (right, Emoji tab only) */}
      <div className="msg-picker-top">
        <button
          type="button"
          className={`msg-picker-icon-btn${searchOpen ? ' on' : ''}`}
          aria-label={`Search ${activeTab}s`}
          onClick={() => {
            setSearchOpen((prev) => {
              const next = !prev;
              if (next) {
                window.setTimeout(() => searchInputRef.current?.focus(), 40);
              } else {
                setSearchQuery('');
              }
              return next;
            });
          }}
        >
          <span aria-hidden="true">🔍</span>
        </button>

        <div className="msg-picker-seg" role="tablist" aria-label="Media type">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'emoji'}
            className={activeTab === 'emoji' ? 'on' : ''}
            onClick={() => switchTab('emoji')}
          >
            😀 Emoji
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'gif'}
            className={activeTab === 'gif' ? 'on' : ''}
            onClick={() => switchTab('gif')}
          >
            GIF
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sticker'}
            className={activeTab === 'sticker' ? 'on' : ''}
            onClick={() => switchTab('sticker')}
          >
            Sticker
          </button>
        </div>

        <div className="msg-picker-right-slot">
          {activeTab === 'emoji' ? (
            <button
              type="button"
              className="msg-picker-icon-btn"
              aria-label="Backspace"
              onClick={onBackspaceEmoji}
            >
              ⌫
            </button>
          ) : null}
        </div>
      </div>

      {/* Inline Search Bar (active tab only) */}
      {searchOpen ? (
        <div className="msg-picker-search">
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === 'emoji'
                ? 'Search emojis…'
                : activeTab === 'gif'
                ? 'Search GIFs…'
                : 'Search stickers…'
            }
            aria-label={`Search ${activeTab}s`}
          />
          {searchQuery ? (
            <button
              type="button"
              className="msg-picker-search-clr"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
            >
              ✕
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Main Scrollable Content Area */}
      <div ref={bodyScrollRef} className="msg-picker-body">
        {/* ================= EMOJI TAB ================= */}
        {activeTab === 'emoji' ? (
          <div className="msg-picker-emoji-wrap">
            {!q && recentEmojis.length > 0 ? (
              <div data-picker-sec="emoji-recent" className="msg-picker-sec">
                <div className="msg-picker-sec-hd">Recent</div>
                <div className="msg-picker-emoji-grid">
                  {recentEmojis.map((em) => (
                    <button
                      key={`rec-${em}`}
                      type="button"
                      className="msg-picker-em-btn"
                      onClick={() => {
                        setRecentEmojis(recordRecentEmoji(em));
                        onInsertEmoji(em);
                      }}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {filteredEmojiCategories.length === 0 ? (
              <div className="msg-picker-empty">No matching emojis</div>
            ) : (
              filteredEmojiCategories.map((cat) => (
                <div key={cat.id} data-picker-sec={`emoji-${cat.id}`} className="msg-picker-sec">
                  <div className="msg-picker-sec-hd">{cat.label}</div>
                  <div className="msg-picker-emoji-grid">
                    {cat.emojis.map((item) => (
                      <button
                        key={`${cat.id}-${item.char}`}
                        type="button"
                        className="msg-picker-em-btn"
                        aria-label={item.name}
                        onClick={() => {
                          setRecentEmojis(recordRecentEmoji(item.char));
                          onInsertEmoji(item.char);
                        }}
                      >
                        {item.char}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}

        {/* ================= GIF TAB ================= */}
        {activeTab === 'gif' ? (
          <div className="msg-picker-gif-wrap">
            {/* PLUS Creation Chips (Upload / Make one / Draw) */}
            <div className="msg-picker-plus-strip">
              <button
                type="button"
                className="msg-picker-plus-chip"
                onClick={() => {
                  if (!isPlus) {
                    onRequireUpgrade();
                    return;
                  }
                  gifUploadInputRef.current?.click();
                }}
              >
                <span>⬆ Upload</span>
                {!isPlus ? <span className="msg-plus-tag">PLUS</span> : null}
              </button>
              <button
                type="button"
                className="msg-picker-plus-chip"
                onClick={() => {
                  if (!isPlus) {
                    onRequireUpgrade();
                    return;
                  }
                  onOpenGifStudio?.('make');
                }}
              >
                <span>✨ Make one</span>
                {!isPlus ? <span className="msg-plus-tag">PLUS</span> : null}
              </button>
              <button
                type="button"
                className="msg-picker-plus-chip"
                onClick={() => {
                  if (!isPlus) {
                    onRequireUpgrade();
                    return;
                  }
                  onOpenGifStudio?.('draw');
                }}
              >
                <span>🎨 Draw</span>
                {!isPlus ? <span className="msg-plus-tag">PLUS</span> : null}
              </button>
            </div>

            {gifSection === 'trending' ? (
              <>
                <div className="msg-picker-sec-hd">
                  {q ? `GIF results (${filteredTrendingGifs.length})` : 'Trending GIFs'}
                </div>
                {filteredTrendingGifs.length === 0 ? (
                  <div className="msg-picker-empty">No matching GIFs</div>
                ) : (
                  <div className="msg-picker-masonry">
                    {filteredTrendingGifs.map((g: LibraryGifItem) => {
                      const isFav = favoriteUrlSet.has(`gif:${g.url}`);
                      const existing = userItemByKey.get(`gif:${g.url}`);
                      const handlers = makeLongPressHandlers(
                        () =>
                          setLpTarget({
                            mode: 'picker',
                            id: existing?.id || g.id,
                            type: 'gif',
                            source: existing?.source || 'library',
                            url: g.url,
                            name: g.name,
                            gif: g.gif,
                            isFavorite: isFav,
                            canRemove: Boolean(existing && existing.source !== 'library'),
                            canReport: true,
                          }),
                        () =>
                          handleSendGifItem({
                            id: g.id,
                            url: g.url,
                            name: g.name,
                            source: 'library',
                            gif: g.gif,
                            existingUserId: existing?.id,
                          })
                      );

                      return (
                        <button
                          key={g.id}
                          type="button"
                          className={`msg-picker-gif-card aspect-${g.aspect}`}
                          aria-label={`Send GIF ${g.name}`}
                          {...handlers}
                        >
                          <GifRenderer gif={g.gif} />
                          {isFav ? <span className="msg-picker-fav-dot" aria-hidden="true">⭐</span> : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="msg-picker-sec-hd">
                  {gifSection === 'recent'
                    ? `Recent GIFs (${filteredUserGifs.length})`
                    : gifSection === 'favorites'
                    ? `Favorite GIFs (${filteredUserGifs.length})`
                    : `My GIFs (${filteredUserGifs.length})`}
                </div>
                {loadingItems && filteredUserGifs.length === 0 ? (
                  <div className="msg-picker-empty">Loading…</div>
                ) : filteredUserGifs.length === 0 ? (
                  <div className="msg-picker-empty">
                    {gifSection === 'recent'
                      ? 'Send a GIF and it will appear here'
                      : gifSection === 'favorites'
                      ? 'Long-press any GIF to add it to Favorites'
                      : 'Your saved & created GIFs appear here'}
                  </div>
                ) : (
                  <div className="msg-picker-masonry">
                    {filteredUserGifs.map((item) => {
                      const builtIn = findBuiltInGifByUrl(item.url);
                      const gifPayload: CrewGifPayload | null =
                        item.payload ||
                        builtIn?.gif ||
                        (item.url && !item.url.startsWith('boardly-gif://')
                          ? { id: item.id, kind: 'file', url: item.url, name: item.name }
                          : null);

                      const handlers = makeLongPressHandlers(
                        () =>
                          setLpTarget({
                            mode: 'picker',
                            id: item.id,
                            type: 'gif',
                            source: item.source,
                            url: item.url,
                            name: item.name,
                            gif: gifPayload,
                            isFavorite: item.is_favorite,
                            canRemove: true,
                            canReport: item.source === 'library',
                          }),
                        () =>
                          handleSendGifItem({
                            id: item.id,
                            url: item.url,
                            name: item.name,
                            source: item.source,
                            gif: gifPayload,
                            existingUserId: item.id,
                          })
                      );

                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="msg-picker-gif-card aspect-wide"
                          aria-label={`Send GIF ${item.name}`}
                          {...handlers}
                        >
                          {gifPayload ? (
                            <GifRenderer gif={gifPayload} />
                          ) : (
                            <img src={item.url} alt={item.name} className="msg-picker-gif-img" />
                          )}
                          {item.is_favorite ? (
                            <span className="msg-picker-fav-dot" aria-hidden="true">⭐</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}

        {/* ================= STICKER TAB ================= */}
        {activeTab === 'sticker' ? (
          <div className="msg-picker-stk-wrap">
            {stickerSection === 'recent' ? (
              <div className="msg-picker-sec">
                <div className="msg-picker-sec-hd">Recent Stickers ({recentStickers.length})</div>
                {recentStickers.length === 0 ? (
                  <div className="msg-picker-empty">Stickers you send appear here</div>
                ) : (
                  <div className="msg-picker-stk-grid">
                    {recentStickers.map((item) => {
                      const handlers = makeLongPressHandlers(
                        () =>
                          setLpTarget({
                            mode: 'picker',
                            id: item.id,
                            type: 'sticker',
                            source: item.source,
                            url: item.url,
                            name: item.name,
                            isFavorite: item.is_favorite,
                            canRemove: true,
                            canReport: item.source === 'library',
                          }),
                        () =>
                          handleSendStickerItem({
                            id: item.id,
                            url: item.url,
                            name: item.name,
                            source: item.source,
                            existingUserId: item.id,
                          })
                      );
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="msg-picker-stk-tile"
                          aria-label={`Send sticker ${item.name}`}
                          {...handlers}
                        >
                          <img src={item.url} alt={item.name} />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : stickerSection === 'favorites' ? (
              <div className="msg-picker-sec">
                <div className="msg-picker-sec-hd">Favorite Stickers ({filteredFavoriteStickers.length})</div>
                {filteredFavoriteStickers.length === 0 ? (
                  <div className="msg-picker-empty">Long-press any sticker to favorite it</div>
                ) : (
                  <div className="msg-picker-stk-grid">
                    {filteredFavoriteStickers.map((item) => {
                      const handlers = makeLongPressHandlers(
                        () =>
                          setLpTarget({
                            mode: 'picker',
                            id: item.id,
                            type: 'sticker',
                            source: item.source,
                            url: item.url,
                            name: item.name,
                            isFavorite: true,
                            canRemove: true,
                            canReport: item.source === 'library',
                          }),
                        () =>
                          handleSendStickerItem({
                            id: item.id,
                            url: item.url,
                            name: item.name,
                            source: item.source,
                            existingUserId: item.id,
                          })
                      );
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="msg-picker-stk-tile"
                          aria-label={`Send sticker ${item.name}`}
                          {...handlers}
                        >
                          <img src={item.url} alt={item.name} />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Main Sticker Grid: First tile = Create sticker (PLUS), then Favorites, then User's stickers, then Built-in packs */}
                <div data-picker-sec="stk-mine" className="msg-picker-sec">
                  <div className="msg-picker-sec-hd">Your Stickers</div>
                  <div className="msg-picker-stk-grid">
                    {/* First tile: Create sticker (PLUS) */}
                    <button
                      type="button"
                      className="msg-picker-stk-create"
                      onClick={() => {
                        if (!isPlus) {
                          onRequireUpgrade();
                          return;
                        }
                        stickerImgInputRef.current?.click();
                      }}
                    >
                      <span className="msg-picker-create-plus">+</span>
                      <span>Create</span>
                      {!isPlus ? <span className="msg-plus-tag">PLUS</span> : null}
                    </button>

                    {/* Favorites first */}
                    {filteredFavoriteStickers.map((item) => {
                      const handlers = makeLongPressHandlers(
                        () =>
                          setLpTarget({
                            mode: 'picker',
                            id: item.id,
                            type: 'sticker',
                            source: item.source,
                            url: item.url,
                            name: item.name,
                            isFavorite: true,
                            canRemove: true,
                            canReport: item.source === 'library',
                          }),
                        () =>
                          handleSendStickerItem({
                            id: item.id,
                            url: item.url,
                            name: item.name,
                            source: item.source,
                            existingUserId: item.id,
                          })
                      );
                      return (
                        <button
                          key={`fav-${item.id}`}
                          type="button"
                          className="msg-picker-stk-tile"
                          aria-label={`Send sticker ${item.name}`}
                          {...handlers}
                        >
                          <img src={item.url} alt={item.name} />
                          <span className="msg-picker-fav-dot" aria-hidden="true">⭐</span>
                        </button>
                      );
                    })}

                    {/* User's own / saved stickers (non-favorite ones so no duplicates; stays visible even if PLUS expired) */}
                    {filteredMyStickers
                      .filter((s) => !s.is_favorite)
                      .map((item) => {
                        const handlers = makeLongPressHandlers(
                          () =>
                            setLpTarget({
                              mode: 'picker',
                              id: item.id,
                              type: 'sticker',
                              source: item.source,
                              url: item.url,
                              name: item.name,
                              isFavorite: false,
                              canRemove: true,
                              canReport: false,
                            }),
                          () =>
                            handleSendStickerItem({
                              id: item.id,
                              url: item.url,
                              name: item.name,
                              source: item.source,
                              existingUserId: item.id,
                            })
                        );
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className="msg-picker-stk-tile"
                            aria-label={`Send sticker ${item.name}`}
                            {...handlers}
                          >
                            <img src={item.url} alt={item.name} />
                          </button>
                        );
                      })}
                  </div>
                </div>

                {/* Built-in Sticker Packs */}
                {filteredBuiltInPacks.length === 0 ? (
                  <div className="msg-picker-empty">No matching stickers</div>
                ) : (
                  filteredBuiltInPacks.map((pack) => (
                    <div
                      key={pack.id}
                      data-picker-sec={`stk-${pack.id}`}
                      className="msg-picker-sec"
                    >
                      <div className="msg-picker-sec-hd">
                        {pack.icon} {pack.name}
                      </div>
                      <div className="msg-picker-stk-grid">
                        {pack.stickers.map((stk: BuiltInStickerItem) => {
                          const isFav = favoriteUrlSet.has(`sticker:${stk.url}`);
                          const existing = userItemByKey.get(`sticker:${stk.url}`);
                          const handlers = makeLongPressHandlers(
                            () =>
                              setLpTarget({
                                mode: 'picker',
                                id: existing?.id || stk.id,
                                type: 'sticker',
                                source: existing?.source || 'library',
                                url: stk.url,
                                name: stk.name,
                                isFavorite: isFav,
                                canRemove: Boolean(existing && existing.source !== 'library'),
                                canReport: true,
                              }),
                            () =>
                              handleSendStickerItem({
                                id: stk.id,
                                url: stk.url,
                                name: stk.name,
                                source: 'library',
                                existingUserId: existing?.id,
                              })
                          );

                          return (
                            <button
                              key={stk.id}
                              type="button"
                              className="msg-picker-stk-tile"
                              aria-label={`Send sticker ${stk.name}`}
                              {...handlers}
                            >
                              <img src={stk.url} alt={stk.name} />
                              {isFav ? (
                                <span className="msg-picker-fav-dot" aria-hidden="true">⭐</span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* Bottom Category / Pack Navigation Bar */}
      <div className="msg-picker-bar" role="navigation" aria-label="Picker categories">
        {activeTab === 'emoji' ? (
          <>
            <button
              type="button"
              className={activeEmojiCat === 'recent' ? 'on' : ''}
              aria-label="Recent emojis"
              onClick={() => {
                setActiveEmojiCat('recent');
                scrollToSection('emoji-recent');
              }}
            >
              🕘
            </button>
            {EMOJI_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={activeEmojiCat === cat.id ? 'on' : ''}
                aria-label={cat.label}
                onClick={() => {
                  setActiveEmojiCat(cat.id);
                  scrollToSection(`emoji-${cat.id}`);
                }}
              >
                {cat.icon}
              </button>
            ))}
          </>
        ) : activeTab === 'gif' ? (
          <>
            <button
              type="button"
              className={gifSection === 'recent' ? 'on' : ''}
              aria-label="Recent GIFs"
              onClick={() => setGifSection('recent')}
            >
              🕘
            </button>
            <button
              type="button"
              className={gifSection === 'favorites' ? 'on' : ''}
              aria-label="Favorite GIFs"
              onClick={() => setGifSection('favorites')}
            >
              ⭐
            </button>
            <button
              type="button"
              className={gifSection === 'trending' ? 'on' : ''}
              aria-label="Trending GIFs"
              onClick={() => setGifSection('trending')}
            >
              🔥
            </button>
            <button
              type="button"
              className={gifSection === 'mine' ? 'on' : ''}
              aria-label="My GIFs"
              onClick={() => setGifSection('mine')}
            >
              👤
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={stickerSection === 'recent' ? 'on' : ''}
              aria-label="Recent stickers"
              onClick={() => setStickerSection('recent')}
            >
              🕘
            </button>
            <button
              type="button"
              className={stickerSection === 'favorites' ? 'on' : ''}
              aria-label="Favorite stickers"
              onClick={() => setStickerSection('favorites')}
            >
              ⭐
            </button>
            <button
              type="button"
              className={stickerSection === 'all' ? 'on' : ''}
              aria-label="All stickers"
              onClick={() => {
                setStickerSection('all');
                window.setTimeout(() => scrollToSection('stk-mine'), 20);
              }}
            >
              👤
            </button>
            {BUILT_IN_STICKER_PACKS.map((pack) => (
              <button
                key={pack.id}
                type="button"
                className={stickerSection === pack.id ? 'on' : ''}
                aria-label={pack.name}
                onClick={() => {
                  setStickerSection('all');
                  window.setTimeout(() => scrollToSection(`stk-${pack.id}`), 30);
                }}
              >
                {pack.icon}
              </button>
            ))}
          </>
        )}
      </div>

      {/* Hidden inputs for PLUS GIF upload and Create Sticker image */}
      <input
        ref={gifUploadInputRef}
        type="file"
        accept="image/gif,image/webp,image/png"
        hidden
        onChange={(e) => void handleGifFilePicked(e)}
      />
      <input
        ref={stickerImgInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg,image/gif"
        hidden
        onChange={handleStickerImagePicked}
      />

      {/* Long-Press Floating Preview & Action Sheet */}
      <MediaLongPressSheet
        target={lpTarget}
        onClose={() => setLpTarget(null)}
        onPickerSend={(t) => {
          if (t.type === 'gif') {
            handleSendGifItem({
              id: t.id,
              url: t.url,
              name: t.name,
              source: t.source,
              gif: t.gif,
              existingUserId: userItemByKey.get(`gif:${t.url}`)?.id,
            });
          } else {
            handleSendStickerItem({
              id: t.id,
              url: t.url,
              name: t.name,
              source: t.source,
              existingUserId: userItemByKey.get(`sticker:${t.url}`)?.id,
            });
          }
        }}
        onPickerToggleFavorite={(t) => void handleToggleFavorite(t)}
        onPickerRemove={(t) => void handleRemoveUserItem(t)}
        onPickerReport={(t) => void handleReportLibraryItem(t)}
      />

      {/* PLUS-Only Create Sticker Cropper Modal (512x512 WebP + optional BG removal) */}
      {creatorOpen && creatorImgSrc ? (
        <div
          className="msg-lp-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Create sticker"
          onClick={() => !creatorBusy && setCreatorOpen(false)}
        >
          <div className="msg-stk-creator" onClick={(e) => e.stopPropagation()}>
            <div className="msg-stk-creator-hd">
              <b>Create sticker (512×512 WebP)</b>
              <button
                type="button"
                className="msg-csb-btn"
                aria-label="Close"
                onClick={() => !creatorBusy && setCreatorOpen(false)}
              >
                ✕
              </button>
            </div>

            <div className="msg-stk-crop-stage">
              <img
                src={creatorImgSrc}
                alt="Sticker crop preview"
                style={{
                  transform: `scale(${creatorZoom}) translate(${creatorOffsetX * 30}%, ${creatorOffsetY * 30}%)`,
                }}
              />
            </div>

            <div className="msg-stk-creator-controls">
              <label>
                <span>Zoom</span>
                <input
                  type="range"
                  min={1}
                  max={2.6}
                  step={0.05}
                  value={creatorZoom}
                  onChange={(e) => setCreatorZoom(Number(e.target.value))}
                />
              </label>
              <label>
                <span>Pan X</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={creatorOffsetX}
                  onChange={(e) => setCreatorOffsetX(Number(e.target.value))}
                />
              </label>
              <label>
                <span>Pan Y</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={creatorOffsetY}
                  onChange={(e) => setCreatorOffsetY(Number(e.target.value))}
                />
              </label>
              <label className="msg-stk-bg-toggle">
                <input
                  type="checkbox"
                  checked={creatorRemoveBg}
                  onChange={(e) => setCreatorRemoveBg(e.target.checked)}
                />
                <span>Remove solid background</span>
              </label>
              <input
                type="text"
                className="msg-stk-name-in"
                value={creatorName}
                onChange={(e) => setCreatorName(e.target.value)}
                placeholder="Sticker name"
                maxLength={40}
              />
            </div>

            <div className="msg-stk-creator-acts">
              <button
                type="button"
                className="msg-req-btn sec"
                disabled={creatorBusy}
                onClick={() => setCreatorOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="msg-req-btn pri"
                disabled={creatorBusy}
                onClick={() => void handleSaveCreatedSticker()}
              >
                {creatorBusy ? 'Saving…' : 'Save sticker'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default ChatMediaPicker;
