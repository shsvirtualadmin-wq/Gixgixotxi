import { useState } from 'react';
import { MessageCircle, Trash2 } from 'lucide-react';
import { AiMentorIcon } from '@/components/ai/AiMentorIcon';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAiChatHistoryPreference } from '@/hooks/useAiChatHistoryPreference';
import { deleteAllAiChatsFromFirestore, setSaveChatHistoryPref } from '@/services/aiMentorsService';
import { SettingsPage } from './SettingsPage';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';
import { SettingsToggleRow } from './SettingsToggleRow';
import { SettingsConfirmSheet } from './SettingsSheet';

export function SettingsAiPrivacy({ accountUid, onBack, navigateTo, scrollContainer }: {
  accountUid: string | null;
  onBack: () => void;
  navigateTo: (path: string) => void;
  scrollContainer: 'window' | 'self';
}) {
  const { t } = useLanguage();
  const saveAiChatHistory = useAiChatHistoryPreference(accountUid);
  const [deleteAiChatsConfirmOpen, setDeleteAiChatsConfirmOpen] = useState(false);
  const [deletingAiChats, setDeletingAiChats] = useState(false);
  const [aiDataFeedback, setAiDataFeedback] = useState<string | null>(null);
  const handleConfirmDeleteAllAiChats = async () => {
    if (!accountUid) return;
    setDeletingAiChats(true);
    setAiDataFeedback(null);
    try {
      const deleted = await deleteAllAiChatsFromFirestore(accountUid);
      setDeleteAiChatsConfirmOpen(false);
      setAiDataFeedback(
        deleted > 0
          ? `Deleted ${deleted} saved AI chat${deleted === 1 ? '' : 's'}.`
          : 'No saved AI chats were found.'
      );
    } catch (err: any) {
      setDeleteAiChatsConfirmOpen(false);
      setAiDataFeedback(err?.message || 'Could not delete AI chats. Try again.');
    } finally {
      setDeletingAiChats(false);
    }
  };

  return (
    <SettingsPage
      title={t('settings.boardlyAi')}
      onBack={onBack}
      scrollContainer={scrollContainer}
    >
      <SettingsGroup label={t('ai.title')}>
        <SettingsRow
          icon={<AiMentorIcon />}
          label={t('nav.aiMentors')}
          subtitle="Noor, Zain, Sehar, Hamza, Mahnoor & Aisha"
          onClick={() => navigateTo('/dashboard/ai')}
        />
      </SettingsGroup>

      <SettingsGroup
        label={t('ai.history')}
        helperText={t('settings.boardlyAiSub')}
      >
        <SettingsToggleRow
          icon={<MessageCircle />}
          label={t('ai.history')}
          checked={saveAiChatHistory}
          onChange={(val) => setSaveChatHistoryPref(accountUid, val)}
        />
      </SettingsGroup>

      <SettingsGroup danger>
        <SettingsRow
          icon={<Trash2 />}
          label={t('common.delete')}
          subtitle={t('ai.history')}
          tone="danger"
          chevron="none"
          onClick={() => setDeleteAiChatsConfirmOpen(true)}
        />
      </SettingsGroup>

      {aiDataFeedback && (
        <p className="px-4 text-[13px] font-medium text-start" style={{ color: 'var(--accent)' }}>
          {aiDataFeedback}
        </p>
      )}

      <SettingsConfirmSheet
        open={deleteAiChatsConfirmOpen}
        onClose={() => setDeleteAiChatsConfirmOpen(false)}
        title={t('common.delete')}
        description={t('settings.boardlyAiSub')}
        confirmLabel={t('common.delete')}
        tone="danger"
        loading={deletingAiChats}
        onConfirm={handleConfirmDeleteAllAiChats}
      />
    </SettingsPage>
  );
}
