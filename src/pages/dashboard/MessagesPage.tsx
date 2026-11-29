import React, { useMemo } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTheme } from '@/hooks/useTheme';
import { PageMeta } from '@/components/ui/PageMeta';
import { SUPER_ADMIN_UID, SUPER_ADMIN_NAME } from '@/constants/superAdmin';
import {
  MessagesDashboardContent,
  type TargetChatUser,
} from '@/components/chat/DirectMessageModal';
import { ChatIcon } from '@/components/chat/v2/ChatIcons';

export function MessagesPage() {
  const { t } = useLanguage();
  const { user, isGuest } = useAuth();
  const { isDark, toggle: toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const params = useParams<{ conversationId?: string }>();
  const location = useLocation();
  const routeState = (location.state || {}) as { partner?: TargetChatUser };

  const initialTab = useMemo<'chat' | 'requests'>(() => {
    const tab = searchParams.get('tab') || searchParams.get('chat');
    if (tab === 'requests' || searchParams.get('requestId')) {
      return 'requests';
    }
    return 'chat';
  }, [searchParams]);

  const initialConversationId = useMemo<string | null>(() => {
    return params.conversationId || searchParams.get('conversationId') || null;
  }, [params.conversationId, searchParams]);

  const initialRequestId = useMemo<string | null>(() => {
    return searchParams.get('requestId') || null;
  }, [searchParams]);

  const initialPartner = useMemo<TargetChatUser | null>(() => {
    if (initialTab === 'requests') return null;

    if (routeState?.partner?.uid && routeState.partner.uid !== user?.uid) {
      return routeState.partner;
    }

    let uid = searchParams.get('uid') || searchParams.get('user') || '';
    const convId =
      params.conversationId || searchParams.get('conversationId') || '';

    if (!uid && convId.startsWith('conv_') && user?.uid) {
      const parts = convId.slice('conv_'.length).split('_');
      if (parts.length === 2) {
        uid =
          parts[0] === user.uid
            ? parts[1]
            : parts[1] === user.uid
            ? parts[0]
            : '';
      }
    }

    if (!uid || uid === user?.uid) return null;
    const defaultName = uid === SUPER_ADMIN_UID ? SUPER_ADMIN_NAME : t('common.student');
    const name = searchParams.get('name') || defaultName;
    return {
      uid,
      displayName: name,
      role: uid === SUPER_ADMIN_UID ? 'admin' : undefined,
    };
  }, [
    searchParams,
    params.conversationId,
    user?.uid,
    initialTab,
    routeState?.partner,
    t,
  ]);

  if (isGuest || (user?.uid && user.uid.startsWith('guest_'))) {
    return (
      <div data-student-page="messages" className="msg-root">
        <PageMeta
          title={`${t('chat.title')} — Boardly`}
          description={t('chat.subtitle')}
          noindex={true}
        />
        <div className="msg-wrap">
          <header className="msg-hd msg-rise" style={{ '--msg-i': 0 } as React.CSSProperties}>
            <div>
              <div className="msg-eb">
                <span className="msg-dt" aria-hidden="true" />
                BOARDLY
              </div>
              <h1 className="msg-d">Messages</h1>
            </div>
            <button
              type="button"
              className="msg-rb msg-hb"
              aria-label="Switch light or dark mode"
              onClick={toggleTheme}
            >
              <ChatIcon name={isDark ? 'sun' : 'moon'} size={20} />
            </button>
          </header>
          <p className="msg-sub msg-rise" style={{ '--msg-i': 1 } as React.CSSProperties}>
            Direct conversations and chat requests with fellow students.
          </p>
          <div className="msg-c msg-emp msg-rise" style={{ '--msg-i': 2 } as React.CSSProperties}>
            <span className="msg-emp-ic">
              <ChatIcon name="inbox" size={22} />
            </span>
            <b>{t('chat.guestTitle')}</b>
            <p>{t('chat.guestDesc')}</p>
            <button
              type="button"
              className="msg-emp-cta"
              onClick={() => navigate('/login')}
            >
              Sign in
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageMeta
        title={`${t('chat.title')} — Boardly`}
        description={t('chat.subtitle')}
        noindex={true}
      />
      <MessagesDashboardContent
        initialTab={initialTab}
        initialPartner={initialPartner}
        initialConversationId={initialConversationId}
        initialRequestId={initialRequestId}
      />
    </>
  );
}

export default MessagesPage;
