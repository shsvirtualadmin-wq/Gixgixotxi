import { Link } from 'react-router-dom';
import {
  BookOpen, Bookmark, ChevronDown, Compass, Gift, GraduationCap, LibraryBig, Settings,
  Trophy, UserRound, X,
} from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

type DashboardMorePanelProps = {
  name: string;
  handle: string;
  pathname: string;
  onClose: () => void;
  onNavigate: () => void;
  onWarm: (route: 'profile' | 'settings' | 'practice' | 'rewards') => void;
};

export function DashboardMorePanel({ name, handle, pathname, onClose, onNavigate, onWarm }: DashboardMorePanelProps) {
  const { t } = useLanguage();
  const shortcuts = [
    ['/dashboard/arena?tab=mock-exams', t('nav.grandLine'), Compass],
    ['/practice', t('nav.practice'), GraduationCap, 'practice'],
    ['/study-material', t('nav.studyMaterial'), LibraryBig],
    ['/formulas', t('nav.formulas'), BookOpen],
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
      <div className="dashboard-more-grip" aria-hidden="true" />
      <header className="dashboard-more-header">
        <Link className="dashboard-more-identity" to="/profile" onClick={onNavigate}
          onPointerDown={() => onWarm('profile')} aria-current={currentPage('/profile')}>
          <span className="dashboard-more-avatar"><UserRound size={21} aria-hidden="true" /></span>
          <span className="dashboard-more-person">
            <span className="dashboard-more-eyebrow">{t('nav.more')}</span>
            <strong>{name || t('nav.profile')}</strong>
            {handle && <small className="ltr-nums">{handle}</small>}
          </span>
        </Link>
        <button autoFocus type="button" aria-label={t('common.close')} onClick={onClose}><X size={20} aria-hidden="true" /></button>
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
      <details className="dashboard-more-tools">
        <summary>{t('nav.moreTools')}<ChevronDown size={17} aria-hidden="true" /></summary>
        <nav aria-label={t('nav.moreTools')}>
          {tools.map(([url, label, Icon, warm]) => (
            <Link key={url} to={url} onClick={onNavigate}
              onPointerDown={warm ? () => onWarm(warm) : undefined} aria-current={currentPage(url)}>
              <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
      </details>
    </div>
  );
}
