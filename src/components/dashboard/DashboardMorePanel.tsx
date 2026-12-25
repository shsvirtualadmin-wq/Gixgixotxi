import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen, Bookmark, ChevronDown, Compass, Gift, GraduationCap, LibraryBig, Settings,
  Trophy, Layers,
} from 'lucide-react';
import { UserAvatar, type UserAvatarSubject } from '@/components/ui/UserAvatar';
import { useLanguage } from '@/contexts/LanguageContext';

type DashboardMorePanelProps = {
  name: string;
  handle: string;
  avatarUser?: UserAvatarSubject | null;
  pathname: string;
  isOpen: boolean;
  onClose: (dragOffset?: number) => void;
  onNavigate: () => void;
  onWarm: (route: 'profile' | 'settings' | 'practice' | 'rewards') => void;
};

export function DashboardMorePanel({ name, handle, avatarUser, pathname, isOpen, onClose, onNavigate, onWarm }: DashboardMorePanelProps) {
  const { t } = useLanguage();
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsId = useId();
  const toolsContent = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; start: number; offset: number }>();
  const suppressClick = useRef(false);

  useEffect(() => {
    if (!isOpen) setToolsOpen(false);
  }, [isOpen]);
  // React 18 does not yet expose inert as a boolean JSX attribute.
  useEffect(() => {
    if (toolsContent.current) toolsContent.current.inert = !toolsOpen;
  }, [toolsOpen]);

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const sheet = event.currentTarget.closest('dialog');
    if (!sheet || sheet.dataset.closing === 'true' || drag.current || !event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    drag.current = { id: event.pointerId, start: event.clientY, offset: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    sheet.dataset.dragging = 'true';
  };
  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    active.offset = Math.max(0, event.clientY - active.start);
    if (Math.abs(event.clientY - active.start) > 8) suppressClick.current = true;
    event.currentTarget.closest('dialog')?.style.setProperty('--boardly-menu-drag-y', `${active.offset}px`);
  };
  const endDrag = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    drag.current = undefined;
    const sheet = event.currentTarget.closest('dialog');
    if (!sheet) return;
    const offset = cancelled ? 0 : Math.max(0, event.clientY - active.start);
    if (offset >= 48 && sheet.open) {
      suppressClick.current = true;
      onClose(offset);
    }
    delete sheet.dataset.dragging;
    sheet.style.removeProperty('--boardly-menu-drag-y');
  };
  const shortcuts = [
    ['/dashboard/arena?tab=mock-exams', t('nav.grandLine'), Compass],
    ['/practice', t('nav.practice'), GraduationCap, 'practice'],
    ['/study-material', t('nav.studyMaterial'), LibraryBig],
    ['/formulas', t('nav.formulas'), BookOpen],
    ['/dashboard/topic-mastery', 'Topic Mastery', Layers],
  ] as const;
  const tools = [
    ['/bookmarks', t('nav.bookmarks'), Bookmark],
    ['/leaderboard', t('grandLine.leaderboard'), Trophy],
    ['/rewards', t('nav.rewards'), Gift, 'rewards'],
    ['/settings', t('nav.settings'), Settings, 'settings'],
  ] as const;
  const currentPage = (url: string) => pathname === url.split('?')[0] ? 'page' : undefined;
  return (
    <div className="dashboard-more-content">
      <button type="button" className="dashboard-more-grip" aria-label={t('common.close')} autoFocus
        onPointerDown={startDrag} onPointerMove={moveDrag}
        onPointerUp={event => endDrag(event)} onPointerCancel={event => endDrag(event, true)}
        onLostPointerCapture={event => endDrag(event, true)}
        onClick={event => {
          if (event.detail === 0 || !suppressClick.current) onClose();
          suppressClick.current = false;
        }}
      />
      <header className="dashboard-more-header">
        <Link className="dashboard-more-identity" to="/profile" onClick={onNavigate}
          onPointerDown={() => onWarm('profile')} aria-current={currentPage('/profile')}>
          <span className="dashboard-more-avatar" aria-hidden="true">
            {isOpen && <UserAvatar user={avatarUser} isSelf unframed size={44} />}
          </span>
          <span className="dashboard-more-person">
            <span className="dashboard-more-eyebrow">{t('nav.more')}</span>
            <strong>{name || t('nav.profile')}</strong>
            {handle && <small className="ltr-nums">{handle}</small>}
          </span>
        </Link>
      </header>
      <nav className="dashboard-more-shortcuts" aria-label={t('nav.more')}>
        {shortcuts.map(([url, label, Icon, warm]) => (
          <Link key={url} to={url} onClick={onNavigate}
            onPointerDown={warm ? () => onWarm(warm) : undefined} aria-current={currentPage(url)}>
            <span className="dashboard-more-tile-icon"><Icon size={20} strokeWidth={1.9} aria-hidden="true" /></span>
            <span>{label}</span>
          </Link>
        ))}
      </nav>
      <div className="dashboard-more-tools" data-expanded={toolsOpen}>
        <button type="button" aria-expanded={toolsOpen} aria-controls={toolsId} onClick={() => setToolsOpen(open => !open)}>
          {t('nav.moreTools')}<ChevronDown size={17} aria-hidden="true" />
        </button>
        <div id={toolsId} className="dashboard-more-tools-reveal" aria-hidden={!toolsOpen}>
          <div ref={toolsContent} className="dashboard-more-tools-clip">
            <nav aria-label={t('nav.moreTools')}>
              {tools.map(([url, label, Icon, warm]) => (
                <Link key={url} to={url} onClick={onNavigate}
                  onPointerDown={warm ? () => onWarm(warm) : undefined} aria-current={currentPage(url)}>
                  <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}
