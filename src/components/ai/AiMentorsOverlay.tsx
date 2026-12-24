import {computeD1CockpitStats} from '@/services/universityMcqService';
import {DEFAULT_D1_UNIVERSITIES} from '@/constants/d1Universities';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { GuestUpgradeModal } from '@/components/auth/GuestUpgradeModal';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useAiCredits } from '@/hooks/useAiCredits';
import { useAiChatHistoryPreference } from '@/hooks/useAiChatHistoryPreference';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { getDisplayName } from '@/utils/displayName';
import {
  AI_DEPTHS,
  AI_MENTORS,
  AISHA_MENTOR_ID,
  calculateMessageCreditCost,
  extractSpokenFromMessage,
  looksLikeRawJsonText,
  getMentorConfig,
  getMentorRequiredPlan,
  isMentorLockedForPlan,
  prepareApiContentsWithSummary,
  resolveAiDepthExecution,
  type AiDepthId,
  type AiMentorId,
  type ApiContentPart,
} from '@/utils/aiMentorsLogic';
import {
  AiMentorApiError,
  deleteAiChatFromFirestore,
  getCachedAiChats,
  loadAiChatsFromFirestore,
  prepareImageAttachment,
  preparePdfAttachment,
  saveAiChatToFirestore,
  sendAiMentorMessage,
  setSaveChatHistoryPref,
  transcribeVoiceAudio,
  type PreparedAttachment,
  type SavedAiChat,
  type StoredAiMessage,
} from '@/services/aiMentorsService';
import {
  formatMentorStyleStatus,
  isDefaultMentorStyle,
  loadCustomizePrefsFromFirestore,
  readLocalCustomizePrefs,
  type StudentCustomizePrefs,
} from '@/services/customizePreferencesService';
import {
  MENTOR_VOICE_PROFILES,
  getSpeechRecognitionCtor,
  loadVoicePrefs,
  saveVoicePrefs,
  speakMentorText,
  startSpeechDictation,
  stopMentorSpeech,
  type DictationHandle,
  type VoicePrefs,
} from '@/utils/aiVoiceEngine';
import './boardlyAi.css';
import { BaiIcon } from './AiIcons';
import { AiStructuredCard } from './AiStructuredCards';
import { AiDrawerSidebar } from './AiDrawerSidebar';
import { AiResponsivePanel } from './AiResponsivePanel';
import { AiSpeedometerSheet } from './AiSpeedometerSheet';
import { AiVoiceSettingsSheet } from './AiVoiceSettingsSheet';
import { AiVoiceCallModal } from './AiVoiceCallModal';
import { AiUpgradeSheet } from './AiUpgradeSheet';

interface MentorThreadState {
  chatId: string;
  messages: StoredAiMessage[];
}

function createChatId(): string {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function createEmptyThread(): MentorThreadState {
  return {
    chatId: createChatId(),
    messages: [],
  };
}

const RING_DOTS = Array.from({ length: 40 }, (_, i) => {
  const a = (i / 40) * Math.PI * 2;
  return {
    cx: (52 + Math.cos(a) * 46).toFixed(2),
    cy: (52 + Math.sin(a) * 46).toFixed(2),
  };
});

const WAVE_BAR_COUNT = 40;
const WAVE_INDICES = Array.from({ length: WAVE_BAR_COUNT }, (_, i) => i);

export interface AiMentorsOverlayProps {
  initialMentor?: AiMentorId;
  initialPrompt?: string;
  initialDepth?: AiDepthId;
  onClose: () => void;
}

const STUDY_STARTERS = [
  ['Explain a concept', 'Explain this in simple steps with a real-life example: '],
  ['Quiz me', 'Give me 5 MCQs on mixed exam topics. Explain each mistake after I answer.'],
  ['Check my solution', 'Check my working and give me a hint at the first mistake. Here is my solution: '],
  ['Plan my revision', 'Make a revision plan with short practice tests. My exam, date and topics are: '],
] as const;

const RegisteredAiMentorsOverlay: React.FC<AiMentorsOverlayProps> = ({
  initialMentor = 0,
  initialPrompt,
  initialDepth,
  onClose,
}) => {
  const navigate = useNavigate();
  const { user, isGuest } = useAuth();
  const { profile } = useUserProfile();
  const { credits, resetCountdown, applyServerUpdate } = useAiCredits();

  useBodyScrollLock(true, 'ai-mentors-overlay');

  const uid = user?.uid || null;
  const studentDisplayName = getDisplayName(
    {
      display_name: profile?.display_name ?? profile?.displayName,
      realName: profile?.realName ?? profile?.name ?? user?.displayName,
      username: profile?.username,
    },
    'friend'
  );
  const firstName = useMemo(() => {
    const clean = studentDisplayName.trim();
    return clean.split(/\s+/)[0] || 'friend';
  }, [studentDisplayName]);

  // History & temporary chat preferences
  const saveHistoryEnabled = useAiChatHistoryPreference(uid);
  const [temporaryState, setTemporaryState] = useState<{ uid: string | null; enabled: boolean }>();
  const temporaryToggle = temporaryState?.uid === uid && temporaryState.enabled;
  const isTemporary = !saveHistoryEnabled || temporaryToggle;

  // Real Customize Mentor Style & Memory preferences (users/{uid}/settings/customize)
  const [customizePrefs, setCustomizePrefs] = useState<StudentCustomizePrefs>(() =>
    readLocalCustomizePrefs(uid)
  );
  const manualDepthOverrideRef = useRef(initialDepth !== undefined);

  // Active mentor & depth
  const [mentorId, setMentorId] = useState<AiMentorId>(() => {
    if (isMentorLockedForPlan(initialMentor, credits.plan, credits.isUnlimited)) {
      return 0;
    }
    return initialMentor;
  });
  const [depthId, setDepthId] = useState<AiDepthId>(() =>
    initialDepth ?? (readLocalCustomizePrefs(uid).mentorStyle.depth === 'short' ? 0 : 1)
  );

  useEffect(() => {
    let cancelled = false;
    const localPrefs = readLocalCustomizePrefs(uid);
    setCustomizePrefs(localPrefs);
    if (!manualDepthOverrideRef.current) {
      setDepthId(localPrefs.mentorStyle.depth === 'short' ? 0 : 1);
    }
    if (!uid || isGuest) return;
    void loadCustomizePrefsFromFirestore(uid).then((remote) => {
      if (cancelled || !remote) return;
      setCustomizePrefs(remote);
      if (!manualDepthOverrideRef.current) {
        setDepthId(remote.mentorStyle.depth === 'short' ? 0 : 1);
      }
    });
    const onFocus = () => {
      const latest = readLocalCustomizePrefs(uid);
      setCustomizePrefs(latest);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [uid, isGuest]);

  // If user's real plan finishes hydrating and unlocks initialMentor, respect it once
  const hydratedInitialMentorRef = useRef(false);
  useEffect(() => {
    if (hydratedInitialMentorRef.current) return;
    if (credits.syncedFromServer) {
      hydratedInitialMentorRef.current = true;
      if (!isMentorLockedForPlan(initialMentor, credits.plan, credits.isUnlimited)) {
        setMentorId(initialMentor);
      }
    }
  }, [credits.syncedFromServer, credits.plan, credits.isUnlimited, initialMentor]);

  // Per-mentor active chat threads
  const [threadsByMentor, setThreadsByMentor] = useState<Record<number, MentorThreadState>>(() => {
    const initial: Record<number, MentorThreadState> = {};
    for (const m of AI_MENTORS) {
      initial[m.id] = createEmptyThread();
    }
    return initial;
  });

  // Saved chats history (Firestore + SWR cache)
  const historyOwner = uid && !isGuest ? uid : null;
  const historyOwnerRef = useRef(historyOwner);
  const [savedChats, setSavedChats] = useState<SavedAiChat[]>(() => getCachedAiChats(historyOwner));

  useEffect(() => {
    if (historyOwnerRef.current !== historyOwner) {
      historyOwnerRef.current = historyOwner;
      setSavedChats(getCachedAiChats(historyOwner));
    }
    if (!historyOwner) return;
    let cancelled = false;
    void loadAiChatsFromFirestore(historyOwner)
      .then((list) => {
        if (!cancelled) setSavedChats(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [historyOwner]);

  // UI states & sheets
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [mentorSheetOpen, setMentorSheetOpen] = useState(false);
  const [speedoOpen, setSpeedoOpen] = useState(false);
  const addAnchorRef = useRef<HTMLButtonElement>(null);
  const mentorAnchorRef = useRef<HTMLButtonElement>(null);
  const [panelAnchor, setPanelAnchor] = useState<HTMLElement | null>(null);
  const openAddPanel = (anchor?: HTMLElement) => {
    setPanelAnchor(anchor ?? null);
    setMentorSheetOpen(false);
    setSpeedoOpen(false);
    setAddSheetOpen(true);
  };
  const openMentorPanel = (anchor?: HTMLElement) => {
    setPanelAnchor(anchor ?? null);
    setAddSheetOpen(false);
    setSpeedoOpen(false);
    setMentorSheetOpen(true);
  };
  const [voiceSettingsOpen, setVoiceSettingsOpen] = useState(false);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const [upgradeSheetState, setUpgradeSheetState] = useState<{ open: boolean; reason: string }>({
    open: false,
    reason: '',
  });
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);

  // Composer state
  const [draft, setDraft] = useState<string>(() => (initialPrompt || '').trim());
  const [attachments, setAttachments] = useState<PreparedAttachment[]>([]);
  const [preview, setPreview] = useState<{ owner: string | null; chat: string; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [regeneratingMsgId, setRegeneratingMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  // Voice preferences & dictation state
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(() => loadVoicePrefs());
  const [voiceTyping, setVoiceTyping] = useState(false);

  // Toast
  const [toastMsg, setToastMsg] = useState('');
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg('');
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  // Refs
  const msgsScrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const dictationRef = useRef<DictationHandle | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaSendAfterRef = useRef<boolean>(false);
  const mediaCancelledRef = useRef<boolean>(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);
  const voiceBaseDraftRef = useRef('');
  const waveBarsRef = useRef<(HTMLElement | null)[]>([]);
  const waveRafRef = useRef<number>(0);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const photosInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const threadsRef = useRef(threadsByMentor);
  threadsRef.current = threadsByMentor;

  const activeMentor = getMentorConfig(mentorId);
  const activeDepth = AI_DEPTHS[depthId] || AI_DEPTHS[1];
  const activeStyleLabel = useMemo(() => {
    if (!isDefaultMentorStyle(customizePrefs.mentorStyle)) {
      return formatMentorStyleStatus(customizePrefs.mentorStyle);
    }
    return activeDepth.label;
  }, [customizePrefs.mentorStyle, activeDepth.label]);
  const activeMemoryTexts = useMemo(() => {
    if (!customizePrefs.memoryEnabled) return [];
    const items = customizePrefs.memoryItems
      .map((m) => m.text.trim())
      .filter(Boolean);
    if (customizePrefs.targetTest.primaryTest) {
      items.push(
        `Target test: ${customizePrefs.targetTest.primaryTest} (goal ${customizePrefs.targetTest.targetScore}/${customizePrefs.targetTest.maxScore})`
      );
    }
    if (customizePrefs.regionBoard.board) {
      items.push(`Board: ${customizePrefs.regionBoard.board}`);
    }
    if (customizePrefs.autoCaptureWeakTopics) {
      const weak=computeD1CockpitStats(uid || undefined, DEFAULT_D1_UNIVERSITIES).weakChapters;
      if (weak.length) items.unshift('Review topics: '+weak.map(w=>w.subject+' / '+w.topic).join(', '));
    }
    return items.slice(0, 8);
  }, [
    uid, customizePrefs.autoCaptureWeakTopics, customizePrefs.memoryEnabled,
    customizePrefs.memoryItems,
    customizePrefs.targetTest.primaryTest,
    customizePrefs.targetTest.targetScore,
    customizePrefs.targetTest.maxScore,
    customizePrefs.regionBoard.board,
  ]);
  const currentThread = threadsByMentor[mentorId] || createEmptyThread();
  const previewText = preview && preview.owner === uid && preview.chat === currentThread.chatId ? preview.text : '';
  const visibleMessages = useMemo(
    () => currentThread.messages.filter((m) => !m.isGreeting),
    [currentThread.messages]
  );

  // Estimate credit cost for current draft + attachments
  const estimatedCost = useMemo(() => {
    const photoCount = attachments.filter((a) => a.kind === 'photo').length;
    const pdfCount = attachments.filter((a) => a.kind === 'pdf').length;
    return calculateMessageCreditCost({
      depth: depthId,
      mentorId,
      visualMode: mentorId === AISHA_MENTOR_ID,
      textLength: draft.trim().length,
      photoCount,
      pdfCount,
      historyMessageCount: visibleMessages.filter((m) => !m.isError).length,
    }).total;
  }, [attachments, depthId, mentorId, draft, visibleMessages]);

  const isOutOfCredits = !credits.isUnlimited && credits.creditsLeft < estimatedCost;

  // Auto-resize textarea
  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(120, Math.max(40, el.scrollHeight))}px`;
  }, []);

  useEffect(() => {
    resizeTextarea();
  }, [draft, resizeTextarea]);

  // Auto-scroll messages when new message arrives or thinking state changes
  useEffect(() => {
    const el = msgsScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [visibleMessages.length, sending, mentorId]);

  useEffect(() => {
    const el = msgsScrollRef.current;
    if (previewText && el && el.scrollHeight - el.scrollTop - el.clientHeight < 150) {
      el.scrollTop = el.scrollHeight;
    }
  }, [previewText]);

  // Cleanup timers, speech, and abort controllers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      if (waveRafRef.current) cancelAnimationFrame(waveRafRef.current);
      abortControllerRef.current?.abort();
      dictationRef.current?.cancel();
      try {
        mediaRecorderRef.current?.stop();
      } catch {
        // ignore
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      stopMentorSpeech();
    };
  }, []);

  // Escape key closes top-most sheet or exits overlay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (upgradeSheetState.open) {
        setUpgradeSheetState({ open: false, reason: '' });
      } else if (voiceSettingsOpen) {
        setVoiceSettingsOpen(false);
      } else if (speedoOpen) {
        setSpeedoOpen(false);
      } else if (mentorSheetOpen) {
        setMentorSheetOpen(false);
      } else if (addSheetOpen) {
        setAddSheetOpen(false);
      } else if (drawerOpen) {
        setDrawerOpen(false);
      } else if (voiceCallOpen) {
        setVoiceCallOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    upgradeSheetState.open,
    voiceSettingsOpen,
    speedoOpen,
    mentorSheetOpen,
    addSheetOpen,
    drawerOpen,
    voiceCallOpen,
    onClose,
  ]);

  // Waveform animation while voiceTyping is active
  useEffect(() => {
    if (!voiceTyping) {
      if (waveRafRef.current) {
        cancelAnimationFrame(waveRafRef.current);
        waveRafRef.current = 0;
      }
      return;
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const tick = (t: number) => {
      waveBarsRef.current.forEach((bar, i) => {
        if (!bar) return;
        const h = reduced
          ? 12
          : 4 +
            Math.abs(Math.sin(t / 130 + i * 0.42)) * 18 +
            Math.abs(Math.cos(t / 85 - i * 0.25)) * 12;
        bar.style.height = `${Math.round(h)}px`;
      });
      waveRafRef.current = requestAnimationFrame(tick);
    };
    waveRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (waveRafRef.current) {
        cancelAnimationFrame(waveRafRef.current);
        waveRafRef.current = 0;
      }
    };
  }, [voiceTyping]);

  // Persist thread to Firestore
  const persistThread = useCallback(
    async (targetMentor: AiMentorId, thread: MentorThreadState) => {
      if (isTemporary || !uid || isGuest) return;
      try {
        const saved = await saveAiChatToFirestore({
          uid,
          chatId: thread.chatId,
          mentor: targetMentor,
          messages: thread.messages,
        });
        if (saved) {
          setSavedChats((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
        }
      } catch {
        // non-blocking persistence error
      }
    },
    [isTemporary, uid, isGuest]
  );

  const openLockedMentorUpgrade = useCallback(
    (lockedMentorId: AiMentorId) => {
      const m = getMentorConfig(lockedMentorId);
      const req = getMentorRequiredPlan(lockedMentorId);
      const planName = req === 'plus' ? 'Boardly Pro' : 'Boardly Plus';
      showToast(`${m.name} requires ${planName}`);
      setUpgradeSheetState({
        open: true,
        reason: `${m.name} (${m.role}) is included in ${planName}. Upgrade to unlock ${m.name} and higher daily AI credits.`,
      });
    },
    [showToast]
  );

  // Core send handler (used by composer, retry, regenerate diagram, redirect, explain simpler, and voice call)
  const sendMessageToMentor = useCallback(
    async (params: {
      text: string;
      attachments?: PreparedAttachment[];
      targetMentor?: AiMentorId;
      stream?: boolean;
      retryErrorMsgId?: string;
      replaceMsgId?: string;
      bypassCache?: boolean;
      onAccepted?: () => void;
    }): Promise<{ rawText: string; spokenText: string } | null> => {
      const targetMentorId = params.targetMentor ?? mentorId;
      const cleanText = params.text.trim();
      const sendAttachments = params.attachments || [];

      if (!cleanText && sendAttachments.length === 0) return null;
      if (sending || abortControllerRef.current) return null;

      if (isMentorLockedForPlan(targetMentorId, credits.plan, credits.isUnlimited)) {
        openLockedMentorUpgrade(targetMentorId);
        return null;
      }

      const activeThread = threadsRef.current[targetMentorId] || createEmptyThread();
      const replaceIdx = params.replaceMsgId
        ? activeThread.messages.findIndex((m) => m.id === params.replaceMsgId)
        : -1;
      const isInPlaceReplace = replaceIdx >= 0;

      const photoCount = sendAttachments.filter((a) => a.kind === 'photo').length;
      const pdfCount = sendAttachments.filter((a) => a.kind === 'pdf').length;
      const costCheck = calculateMessageCreditCost({
        depth: depthId,
        mentorId: targetMentorId,
        visualMode: targetMentorId === AISHA_MENTOR_ID,
        textLength: cleanText.length,
        photoCount,
        pdfCount,
        historyMessageCount: activeThread.messages.filter((m) => !m.isGreeting && !m.isError).length,
      }).total;

      if (!credits.isUnlimited && credits.creditsLeft < costCheck) {
        setUpgradeSheetState({
          open: true,
          reason: `You need ${costCheck} credit${costCheck === 1 ? '' : 's'} for this message, and you have ${credits.creditsLeft} left this month. Monthly credits refresh on the 1st at 12:00 AM PKT.`,
        });
        return null;
      }

      params.onAccepted?.();

      // Build user message & history
      const attachmentLabels = sendAttachments.map((a) =>
        a.kind === 'photo' ? `📷 ${a.name}` : `📄 ${a.name}`
      );
      const userMsgId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      const baseHistory = isInPlaceReplace
        ? activeThread.messages
        : params.retryErrorMsgId
          ? activeThread.messages.filter((m) => m.id !== params.retryErrorMsgId)
          : activeThread.messages;

      const nextMessages: StoredAiMessage[] =
        isInPlaceReplace || params.retryErrorMsgId
          ? baseHistory
          : [
              ...baseHistory,
              {
                id: userMsgId,
                role: 'user',
                text: cleanText,
                attachmentLabels: attachmentLabels.length ? attachmentLabels : undefined,
                createdAt: Date.now(),
              },
            ];

      const updatedThreadBefore: MentorThreadState = {
        chatId: activeThread.chatId,
        messages: nextMessages,
      };

      if (!isInPlaceReplace) {
        setThreadsByMentor((prev) => ({
          ...prev,
          [targetMentorId]: updatedThreadBefore,
        }));
      }

      // Build API contents with depth-aware history trimming
      const depthPlan = resolveAiDepthExecution({
        mentorId: targetMentorId,
        depthId,
        visualMode: targetMentorId === AISHA_MENTOR_ID,
        questionText: cleanText,
      });

      const currentParts: ApiContentPart[] = [];
      if (cleanText) {
        currentParts.push({ text: cleanText });
      }
      for (const att of sendAttachments) {
        currentParts.push({
          inlineData: {
            mimeType: att.mimeType,
            data: att.base64Data,
          },
        });
      }

      // When replacing a failed message in place, slice history strictly prior to that message's user prompt
      let historyBeforePrompt = nextMessages.slice(0, -1);
      if (isInPlaceReplace) {
        let promptIdx = replaceIdx - 1;
        while (promptIdx >= 0 && activeThread.messages[promptIdx]?.role !== 'user') {
          promptIdx -= 1;
        }
        historyBeforePrompt = promptIdx >= 0 ? activeThread.messages.slice(0, promptIdx) : [];
      }

      const messagesForApi = [
        ...historyBeforePrompt.map((m) => ({
          role: m.role,
          text: m.text,
          isGreeting: m.isGreeting,
          isError: m.isError,
        })),
        {
          role: 'user' as const,
          text: cleanText,
          parts: currentParts,
        },
      ];

      const apiContents = prepareApiContentsWithSummary(
        messagesForApi,
        depthPlan.maxHistoryMessages
      );

      // Attach real Customize Mentor Style & Memory preferences to the AI request
      const style = customizePrefs.mentorStyle;
      const prefDirectives: string[] = [];
      if (!isDefaultMentorStyle(style)) {
        prefDirectives.push(`Tone: ${style.tone}`);
        if (depthId !== 0) prefDirectives.push(`Explanation depth: ${style.depth}`);
        if (style.language !== 'english') {
          prefDirectives.push(`Language: ${style.language}`);
        }
        if (!style.useEmoji) prefDirectives.push('Avoid emojis');
        if (!style.useHeadersLists && targetMentorId !== AISHA_MENTOR_ID) {
          prefDirectives.push('Keep text explanations concise without markdown headers');
        }
        if (style.customInstructions.trim()) {
          prefDirectives.push(`Custom instruction: ${style.customInstructions.trim().slice(0, 240)}`);
        }
      }
      if (activeMemoryTexts.length > 0) {
        prefDirectives.push(`Student memory: ${activeMemoryTexts.join('; ')}`);
      }

      const enrichedContents =
        prefDirectives.length > 0 && apiContents.length > 0
          ? apiContents.map((msg, idx) => {
              if (idx !== apiContents.length - 1 || msg.role !== 'user') return msg;
              const prefix = `[Student preferences — ${prefDirectives.join(' | ')}]\n\n`;
              const nextParts = msg.parts.map((part, pIdx) =>
                pIdx === 0 && 'text' in part && typeof part.text === 'string'
                  ? { ...part, text: `${prefix}${part.text}` }
                  : part
              );
              return { ...msg, parts: nextParts };
            })
          : apiContents;

      setSending(true);
      if (isInPlaceReplace && params.replaceMsgId) {
        setRegeneratingMsgId(params.replaceMsgId);
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      // Render partial prose only. The final response owns cards, credits and persistence.
      let lastPaint = -Infinity;
      const onDelta = (_delta: string, fullText: string) => {
        if (controller.signal.aborted || abortControllerRef.current !== controller) return;
        const now = performance.now();
        if (now - lastPaint < 100) return;
        lastPaint = now;
        if (!fullText.trim() || /^\s*(?:\[|\{|<|\x60{3})/.test(fullText) || looksLikeRawJsonText(fullText)) {
          setPreview(null);
          return;
        }
        setPreview({ owner: uid, chat: updatedThreadBefore.chatId, text: fullText });
      };

      try {
        const res = await sendAiMentorMessage({
          mentor: targetMentorId,
          depth: depthId,
          contents: enrichedContents,
          signal: controller.signal,
          stream: params.stream !== false,
          onDelta: params.stream !== false && !isInPlaceReplace && targetMentorId !== AISHA_MENTOR_ID
            ? onDelta : undefined,
          visualEnabled: targetMentorId === AISHA_MENTOR_ID,
          bypassCache: params.bypassCache === true,
          mentorStyle: style as unknown as Record<string, unknown>,
          memoryItems: activeMemoryTexts,
        });

        applyServerUpdate({
          creditsLeft: res.creditsLeft,
          creditsUsed: res.creditsUsed,
          dailyLimit: res.dailyLimit,
          isUnlimited: res.isUnlimited,
          cost: res.cost || costCheck,
          resetAt: res.resetAt,
          dateKey: res.dateKey,
        });

        const modelMsg: StoredAiMessage = {
          id: isInPlaceReplace && params.replaceMsgId
            ? params.replaceMsgId
            : `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'model',
          text: res.text,
          isVisualScene: res.isVisualScene,
          sceneCacheHit: res.cacheHit,
          createdAt: Date.now(),
        };

        const latestMessages = threadsRef.current[targetMentorId]?.messages || updatedThreadBefore.messages;
        const completedMessages = isInPlaceReplace
          ? latestMessages.map((m) => (m.id === params.replaceMsgId ? modelMsg : m))
          : [...updatedThreadBefore.messages, modelMsg];

        const completedThread: MentorThreadState = {
          chatId: updatedThreadBefore.chatId,
          messages: completedMessages,
        };

        setThreadsByMentor((prev) => ({
          ...prev,
          [targetMentorId]: completedThread,
        }));

        void persistThread(targetMentorId, completedThread);

        return {
          rawText: res.text,
          spokenText: extractSpokenFromMessage(res.text),
        };
      } catch (err: any) {
        if (err instanceof AiMentorApiError && err.code === 'ABORTED') {
          showToast('Stopped');
          return null;
        }

        if (err instanceof AiMentorApiError) {
          if (typeof err.creditsLeft === 'number') {
            applyServerUpdate({
              creditsLeft: err.creditsLeft,
              dailyLimit: err.dailyLimit,
              resetAt: err.resetAt,
            });
          }
          if (
            err.code === 'MENTOR_PLAN_REQUIRED' ||
            err.code === 'DEPTH_LOCKED' ||
            err.code === 'PRO_DEPTH_REQUIRED' ||
            err.code === 'INSUFFICIENT_CREDITS'
          ) {
            setUpgradeSheetState({
              open: true,
              reason: err.message,
            });
          }
        }

        const errMsg: StoredAiMessage = {
          id: isInPlaceReplace && params.replaceMsgId
            ? params.replaceMsgId
            : `e_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'model',
          text: err?.message || 'AI Mentor is busy, please retry',
          isError: true,
          errorStage: err instanceof AiMentorApiError ? err.stage : undefined,
          errorDetail:
            err instanceof AiMentorApiError
              ? err.detail
              : typeof err?.message === 'string'
                ? err.message
                : undefined,
          retryPayload: {
            text: cleanText,
            attachments: sendAttachments,
          },
          createdAt: Date.now(),
        };

        setThreadsByMentor((prev) => {
          const cur = prev[targetMentorId] || updatedThreadBefore;
          return {
            ...prev,
            [targetMentorId]: {
              chatId: updatedThreadBefore.chatId,
              messages: isInPlaceReplace
                ? cur.messages.map((m) => (m.id === params.replaceMsgId ? errMsg : m))
                : [...updatedThreadBefore.messages, errMsg],
            },
          };
        });
        return null;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setPreview(null);
        }
        setSending(false);
        setRegeneratingMsgId(null);
      }
    },
    [
      mentorId,
      uid,
      sending,
      credits.plan,
      credits.isUnlimited,
      credits.creditsLeft,
      depthId,
      customizePrefs.mentorStyle,
      activeMemoryTexts,
      openLockedMentorUpgrade,
      applyServerUpdate,
      persistThread,
      showToast,
    ]
  );

  // Composer submit
  const handleSendFromComposer = useCallback(() => {
    const text = draft.trim();
    const atts = attachments;
    if (!text && atts.length === 0) return;
    void sendMessageToMentor({
      text, attachments: atts, stream: true,
      onAccepted: () => {
        setDraft('');
        setAttachments([]);
        if (textareaRef.current) textareaRef.current.style.height = 'auto';
      },
    });
  }, [draft, attachments, sendMessageToMentor]);

  // Scope guard redirect & Explain simpler with Hamza
  const handleRedirectMentor = useCallback(
    (targetMentor: AiMentorId, originalQuestion: string) => {
      if (isMentorLockedForPlan(targetMentor, credits.plan, credits.isUnlimited)) {
        openLockedMentorUpgrade(targetMentor);
        return;
      }
      const targetCfg = getMentorConfig(targetMentor);
      setMentorId(targetMentor);
      showToast(`Switched to ${targetCfg.name}`);
      const q = originalQuestion.trim();
      if (q) {
        void sendMessageToMentor({
          text: q,
          targetMentor,
          stream: true,
        });
      }
    },
    [credits.plan, credits.isUnlimited, openLockedMentorUpgrade, sendMessageToMentor, showToast]
  );

  const handleExplainSimplerWithHamza = useCallback(
    (prompt: string) => {
      handleRedirectMentor(3, prompt);
    },
    [handleRedirectMentor]
  );

  // Voice typing (SpeechRecognition + MediaRecorder fallback)
  const stopVoiceTyping = useCallback(
    (sendAfter = false) => {
      if (dictationRef.current) {
        dictationRef.current.stop(sendAfter);
        return;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaSendAfterRef.current = sendAfter;
        mediaCancelledRef.current = false;
        try {
          mediaRecorderRef.current.stop();
        } catch {
          setVoiceTyping(false);
        }
        return;
      }
      setVoiceTyping(false);
    },
    []
  );

  const cancelVoiceTyping = useCallback(() => {
    if (dictationRef.current) {
      dictationRef.current.cancel();
      dictationRef.current = null;
      setDraft(voiceBaseDraftRef.current);
      setVoiceTyping(false);
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaCancelledRef.current = true;
      mediaSendAfterRef.current = false;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    setDraft(voiceBaseDraftRef.current);
    setVoiceTyping(false);
  }, []);

  const startVoiceTyping = useCallback(() => {
    if (voiceTyping || sending) return;
    stopMentorSpeech();
    setSpeakingMsgId(null);
    voiceBaseDraftRef.current = draft.trim();

    const SR = getSpeechRecognitionCtor();
    if (SR) {
      setVoiceTyping(true);
      const handle = startSpeechDictation({
        lang: voicePrefs.lang,
        continuous: true,
        onTranscript: (spoken) => {
          const base = voiceBaseDraftRef.current;
          setDraft(base ? `${base} ${spoken}` : spoken);
        },
        onFinish: (finalText, shouldSend) => {
          dictationRef.current = null;
          setVoiceTyping(false);
          const base = voiceBaseDraftRef.current;
          const combined = (base && finalText ? `${base} ${finalText}` : finalText || base).trim();
          setDraft(combined);
          if (shouldSend && combined) {
            setDraft('');
            const atts = attachments;
            setAttachments([]);
            void sendMessageToMentor({ text: combined, attachments: atts, stream: true });
          }
        },
        onCancel: () => {
          dictationRef.current = null;
          setVoiceTyping(false);
          setDraft(voiceBaseDraftRef.current);
        },
        onError: (code) => {
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            showToast('Microphone permission denied');
          } else if (code !== 'no-speech') {
            showToast('Voice input unavailable');
          }
        },
      });
      if (handle) {
        dictationRef.current = handle;
      } else {
        setVoiceTyping(false);
      }
      return;
    }

    // Fallback: MediaRecorder -> /api/ai action:'transcribe'
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Voice typing is not supported in this browser');
      return;
    }

    setVoiceTyping(true);
    mediaCancelledRef.current = false;
    mediaSendAfterRef.current = false;
    mediaChunksRef.current = [];

    void navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        mediaStreamRef.current = stream;
        const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
        const recorder = new MediaRecorder(stream, { mimeType: mime });
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) mediaChunksRef.current.push(ev.data);
        };

        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
          mediaRecorderRef.current = null;
          setVoiceTyping(false);

          if (mediaCancelledRef.current || mediaChunksRef.current.length === 0) {
            return;
          }

          const blob = new Blob(mediaChunksRef.current, { type: mime });
          const reader = new FileReader();
          reader.onloadend = () => {
            const dataUrl = String(reader.result || '');
            const base64 = dataUrl.split(',')[1] || '';
            if (!base64) return;
            showToast('Transcribing…');
            void transcribeVoiceAudio({
              audioBase64: base64,
              mimeType: mime,
              lang: voicePrefs.lang,
            })
              .then((transcript) => {
                const base = voiceBaseDraftRef.current;
                const combined = (base && transcript ? `${base} ${transcript}` : transcript || base).trim();
                if (mediaSendAfterRef.current && combined) {
                  setDraft('');
                  const atts = attachments;
                  setAttachments([]);
                  void sendMessageToMentor({ text: combined, attachments: atts, stream: true });
                } else {
                  setDraft(combined);
                }
              })
              .catch(() => {
                showToast('Could not transcribe audio');
              });
          };
          reader.readAsDataURL(blob);
        };

        recorder.start();
      })
      .catch(() => {
        setVoiceTyping(false);
        showToast('Microphone permission denied');
      });
  }, [
    voiceTyping,
    sending,
    draft,
    voicePrefs.lang,
    attachments,
    sendMessageToMentor,
    showToast,
  ]);

  // Attachment handlers
  const handleFilesSelected = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const files = Array.from(fileList);
      const next: PreparedAttachment[] = [...attachments];

      for (const file of files) {
        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        const isImg = file.type.startsWith('image/');
        if (!isPdf && !isImg) {
          showToast('Only images and PDF files are supported');
          continue;
        }
        try {
          if (isImg) {
            const maxPhotos = 3;
            const existingPhotos = next.filter((a) => a.kind === 'photo').length;
            if (existingPhotos >= maxPhotos) {
              showToast(`Up to ${maxPhotos} photos per message`);
              continue;
            }
            const prepared = await prepareImageAttachment(file);
            next.push(prepared);
          } else {
            const maxPdfs = 1;
            const existingPdfs = next.filter((a) => a.kind === 'pdf').length;
            if (existingPdfs >= maxPdfs) {
              showToast(`Up to ${maxPdfs} PDF per message`);
              continue;
            }
            const prepared = await preparePdfAttachment(file);
            next.push(prepared);
          }
        } catch (err: any) {
          showToast(err?.message || 'Could not attach file');
        }
      }

      setAttachments(next);
      setAddSheetOpen(false);
    },
    [attachments, showToast]
  );

  // Listen button on mentor messages — speaks ONLY clean spoken text
  const handleListenToggle = useCallback(
    (msg: StoredAiMessage) => {
      if (speakingMsgId === msg.id) {
        stopMentorSpeech();
        setSpeakingMsgId(null);
        return;
      }
      const spoken = extractSpokenFromMessage(msg.text);
      if (!spoken) {
        showToast('Nothing to read aloud');
        return;
      }
      setSpeakingMsgId(msg.id);
      speakMentorText(spoken, mentorId, {
        lang: voicePrefs.lang,
        rate: voicePrefs.rate,
        onEnd: () => {
          setSpeakingMsgId((cur) => (cur === msg.id ? null : cur));
        },
      });
    },
    [speakingMsgId, mentorId, voicePrefs.lang, voicePrefs.rate, showToast]
  );

  // Drawer actions
  const handleNewChat = useCallback(() => {
    stopMentorSpeech();
    setSpeakingMsgId(null);
    setThreadsByMentor((prev) => ({
      ...prev,
      [mentorId]: createEmptyThread(),
    }));
    showToast('New chat started');
  }, [mentorId, showToast]);

  const handleSelectSavedChat = useCallback(
    (chat: SavedAiChat) => {
      stopMentorSpeech();
      setSpeakingMsgId(null);
      if (isMentorLockedForPlan(chat.mentor, credits.plan, credits.isUnlimited)) {
        openLockedMentorUpgrade(chat.mentor);
        return;
      }
      setMentorId(chat.mentor);
      setThreadsByMentor((prev) => ({
        ...prev,
        [chat.mentor]: {
          chatId: chat.id,
          messages: chat.messages.map((m, idx) => ({
            id: `${chat.id}_${idx}`,
            role: m.role,
            text: m.text,
          })),
        },
      }));
    },
    [credits.plan, credits.isUnlimited, openLockedMentorUpgrade]
  );

  const handleDeleteSavedChat = useCallback(
    async (chatId: string) => {
      setSavedChats((prev) => prev.filter((c) => c.id !== chatId));
      if (currentThread.chatId === chatId) {
        setThreadsByMentor((prev) => ({
          ...prev,
          [mentorId]: createEmptyThread(),
        }));
      }
      if (uid && !isGuest) {
        await deleteAiChatFromFirestore(uid, chatId).catch(() => {});
      }
      showToast('Chat deleted');
    },
    [currentThread.chatId, mentorId, uid, isGuest, showToast]
  );

  // Voice prefs persistence
  const handleUpdateVoicePrefs = useCallback((next: VoicePrefs) => {
    setVoicePrefs(next);
    saveVoicePrefs(next);
  }, []);

  // Mentor picker selection
  const handlePickMentor = useCallback(
    (id: AiMentorId) => {
      if (isMentorLockedForPlan(id, credits.plan, credits.isUnlimited)) {
        openLockedMentorUpgrade(id);
        return;
      }
      stopMentorSpeech();
      setSpeakingMsgId(null);
      setMentorId(id);
      setMentorSheetOpen(false);
    },
    [credits.plan, credits.isUnlimited, openLockedMentorUpgrade]
  );

  // Toggle temporary chat
  const handleToggleTemporary = () => {
    if (!saveHistoryEnabled) {
      setSaveChatHistoryPref(uid, true);
      setTemporaryState({ uid, enabled: false });
      showToast('Chat history saving enabled');
      return;
    }
    const next = !temporaryToggle;
    setTemporaryState({ uid, enabled: next });
    showToast(next ? 'Temporary chat on — not saved' : 'Temporary chat off');
  };

  // Press-and-hold 450ms on textarea to dictate
  const handleTextareaPointerDown = () => {
    if (voiceTyping || sending) return;
    holdTriggeredRef.current = false;
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      holdTriggeredRef.current = true;
      startVoiceTyping();
    }, 450);
  };

  const clearTextareaHold = (release = false) => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (release && holdTriggeredRef.current && voiceTyping) {
      holdTriggeredRef.current = false;
      stopVoiceTyping(false);
    }
  };

  const canSend = (draft.trim().length > 0 || attachments.length > 0) && !isOutOfCredits;

  const isEmptyChat = visibleMessages.length === 0 && !sending;
  const emptyChatActions = (
    <>
      {!draft.trim() && attachments.length === 0 && !voiceTyping && !voiceCallOpen && !isOutOfCredits && (
        <div className="bai-starters" role="group" aria-label="Start a study question">
          {STUDY_STARTERS.map(([label, prompt]) => (
            <button key={label} type="button" onClick={() => {
              if (label === 'Quiz me' && mentorId !== 1) handlePickMentor(1);
              setDraft(prompt);
              textareaRef.current?.focus();
            }}>
              {label}<span aria-hidden="true">↗</span>
            </button>
          ))}
        </div>
      )}
      <button type="button" className="bai-history-link" onClick={() => setDrawerOpen(true)}>
        <BaiIcon name="search" size={16} /> Search saved chats
      </button>
    </>
  );

  const content = (
    <div
      className={`bai-root${drawerOpen ? ' bai-so' : ''}`}
      style={{ '--ac': activeMentor.accent } as React.CSSProperties}
    >
      {/* Hidden real file pickers */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={photosInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.currentTarget.value = '';
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        accept="application/pdf,image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.currentTarget.value = '';
        }}
      />

      {/* Responsive conversation workspace; composer state is shared at every width. */}
      <div className={`bai-app${isEmptyChat ? ' bai-home' : ''}`}>
        <header className="bai-hdr">
          <button
            type="button"
            className="bai-rb"
            onClick={() => setDrawerOpen((open) => !open)}
            aria-label={drawerOpen ? "Close chat history and settings" : "Open chat history and settings"}
            aria-expanded={drawerOpen}
            title="Chat history and settings"
          >
            <BaiIcon name="menu" />
          </button>

          <div className="bai-tmp">{isTemporary ? 'Temporary chat' : 'Boardly AI'}</div>

          <div className="bai-hdr-r">
            <button
              type="button"
              className={`bai-rb${isTemporary ? ' on' : ''}`}
              onClick={handleToggleTemporary}
              aria-label="Toggle temporary chat"
              aria-pressed={isTemporary}
              title="Temporary chat"
            >
              <BaiIcon name="ghost" />
            </button>
            <button
              type="button"
              className="bai-rb"
              onClick={onClose}
              aria-label="Back to Boardly"
              title="Back to Boardly"
            >
              <BaiIcon name="back" />
            </button>
          </div>
        </header>


        <div className="bai-workspace">
        {/* Chat area or empty state */}
        <div ref={msgsScrollRef} className="bai-msgs">
          {isEmptyChat ? (
            <div className="bai-empty">
              <div className="bai-ring">
                <svg viewBox="0 0 104 104" aria-hidden="true">
                  {RING_DOTS.map((dot, idx) => (
                    <circle
                      key={idx}
                      cx={dot.cx}
                      cy={dot.cy}
                      r={idx % 2 === 0 ? 1.8 : 1.15}
                      fill="var(--ac)"
                      opacity={idx % 2 === 0 ? 0.9 : 0.45}
                    />
                  ))}
                </svg>
                <b className="bai-d" style={{ background: activeMentor.accent }}>
                  {activeMentor.name[0]}
                </b>
              </div>
              <h1>What are you studying?</h1>
              <span data-boardly-motion-lead className="bai-tag">
                {activeMentor.name} · {activeMentor.role}
                {customizePrefs.memoryEnabled && activeMemoryTexts.length > 0
                  ? ` · Memory (${activeMemoryTexts.length})`
                  : ''}
              </span>
              <div className="bai-mobile-actions">{emptyChatActions}</div>
            </div>
          ) : (
            <>
              {visibleMessages.map((msg, msgIdx) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="bai-u">
                      {Array.isArray(msg.attachmentLabels) && msg.attachmentLabels.length > 0 && (
                        <div className="bai-u-atts">
                          {msg.attachmentLabels.map((lbl, i) => (
                            <span key={i} className="bai-u-att">
                              {lbl}
                            </span>
                          ))}
                        </div>
                      )}
                      {msg.text}
                    </div>
                  );
                }

                let prevUserText = '';
                for (let k = msgIdx - 1; k >= 0; k--) {
                  if (visibleMessages[k]?.role === 'user' && visibleMessages[k]?.text) {
                    prevUserText = visibleMessages[k].text;
                    break;
                  }
                }

                return (
                  <div key={msg.id} className="bai-a">
                    <div className="bai-a-av bai-d">{activeMentor.name[0]}</div>
                    <div className="bai-a-body">
                      {msg.isError ? (
                        <div className="bai-err">
                          <div>{msg.text}</div>
                          {msg.retryPayload && (
                            <button
                              type="button"
                              onClick={() => {
                                void sendMessageToMentor({
                                  text: msg.retryPayload!.text,
                                  attachments: msg.retryPayload!.attachments,
                                  retryErrorMsgId: msg.id,
                                  stream: true,
                                });
                              }}
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          <AiStructuredCard
                            rawText={msg.text}
                            msgId={msg.id}
                            chatId={currentThread.chatId}
                            uid={uid}
                            mentorId={mentorId}
                            onRedirectMentor={handleRedirectMentor}
                            onExplainSimplerWithHamza={handleExplainSimplerWithHamza}
                            isRegenerating={regeneratingMsgId === msg.id}
                            onRegenerateDiagram={
                              prevUserText
                                ? () => {
                                    if (sending) return;
                                    void sendMessageToMentor({
                                      text: prevUserText,
                                      replaceMsgId: msg.id,
                                      bypassCache: true,
                                      stream: true,
                                    });
                                  }
                                : undefined
                            }
                          />
                          <div className="bai-msg-acts">
                            <button
                              type="button"
                              className={`bai-spk${speakingMsgId === msg.id ? ' speaking' : ''}`}
                              onClick={() => handleListenToggle(msg)}
                              aria-label={
                                speakingMsgId === msg.id ? 'Stop listening' : 'Listen to reply'
                              }
                            >
                              <BaiIcon name="vol" size={16} />
                              <span>{speakingMsgId === msg.id ? 'Stop' : 'Listen'}</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {sending && !regeneratingMsgId && (
                <div className="bai-a">
                  <div className="bai-a-av bai-d">{activeMentor.name[0]}</div>
                  <div className="bai-a-body">
                    {previewText ? (
                      <div aria-busy="true" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{previewText}</div>
                    ) : (
                    <div className="bai-th" aria-label={`${activeMentor.name} is thinking`}>
                      <i />
                      <i />
                      <i />
                    </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Phone bottom composer / centered workspace composer on larger screens */}
        <div className="bai-bar">
          <div className="bai-mline">
            <button
              type="button"
              ref={mentorAnchorRef}
              className="bai-chip"
              onClick={(e) => mentorSheetOpen ? setMentorSheetOpen(false) : openMentorPanel(e.currentTarget)}
              aria-label="Select mentor and style"
              aria-haspopup="dialog"
              aria-expanded={mentorSheetOpen || speedoOpen}
              aria-controls={speedoOpen ? 'bai-depth-panel' : 'bai-mentor-panel'}
            >
              <span>{activeMentor.name}</span>
              <small>{activeStyleLabel}</small>
              <BaiIcon name="updn" size={14} />
            </button>

            <span className="bai-cr">
              {credits.isUnlimited
                ? '∞ credits'
                : `${credits.creditsLeft}/${credits.dailyLimit} cr`}
            </span>
          </div>

          {isOutOfCredits && (
            <div className="bai-lim">
              <b>Out of daily credits</b>
              <small>Resets at 12:00 AM PKT ({resetCountdown})</small>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/dashboard/plan');
                }}
              >
                Upgrade
              </button>
            </div>
          )}

          <div className="bai-cm">
            {attachments.length > 0 && (
              <div className="bai-att-bar">
                {attachments.map((att) => (
                  <span key={att.id} className="bai-att-pill">
                    <span>
                      {att.kind === 'photo' ? '📷' : '📄'} {att.name}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${att.name}`}
                      onClick={() =>
                        setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                    >
                      <BaiIcon name="x" size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {voiceTyping ? (
              <div className="bai-vrow">
                <button
                  type="button"
                  className="bai-rb"
                  onClick={cancelVoiceTyping}
                  aria-label="Cancel voice typing"
                >
                  <BaiIcon name="x" />
                </button>

                <div className="bai-vw" aria-label="Listening waveform">
                  {WAVE_INDICES.map((i) => (
                    <i
                      key={i}
                      ref={(el) => {
                        waveBarsRef.current[i] = el;
                      }}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  className="bai-rb"
                  onClick={() => stopVoiceTyping(false)}
                  aria-label="Stop dictation and keep text"
                >
                  <BaiIcon name="stop" size={18} />
                </button>

                <button
                  type="button"
                  className="bai-send"
                  onClick={() => stopVoiceTyping(true)}
                  aria-label="Stop dictation and send"
                >
                  <BaiIcon name="up" />
                </button>
              </div>
            ) : (
              <div className="bai-row">
                <button
                  type="button"
                  ref={addAnchorRef}
                  className="bai-rb"
                  onClick={(e) => addSheetOpen ? setAddSheetOpen(false) : openAddPanel(e.currentTarget)}
                  aria-label="Add to chat"
                  aria-haspopup="dialog"
                  aria-expanded={addSheetOpen}
                  aria-controls="bai-add-panel"
                >
                  <BaiIcon name="plus" />
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (canSend && !sending) {
                        handleSendFromComposer();
                      }
                    }
                  }}
                  onPointerDown={handleTextareaPointerDown}
                  onPointerUp={() => clearTextareaHold(true)}
                  onPointerCancel={() => clearTextareaHold(false)}
                  onPointerLeave={() => clearTextareaHold(false)}
                  placeholder={visibleMessages.length ? 'Reply or hold to talk' : 'Ask a question…'}
                  aria-label={`Message ${activeMentor.name}`}
                  disabled={isOutOfCredits}
                />

                <button
                  type="button"
                  className="bai-rb"
                  onClick={startVoiceTyping}
                  disabled={sending || isOutOfCredits}
                  aria-label="Voice typing"
                >
                  <BaiIcon name="mic" />
                </button>

                {sending ? (
                  <button
                    type="button"
                    className="bai-send"
                    onClick={() => abortControllerRef.current?.abort()}
                    aria-label="Stop generating"
                  >
                    <BaiIcon name="stop" size={18} />
                  </button>
                ) : draft.trim().length > 0 || attachments.length > 0 ? (
                  <button
                    type="button"
                    className="bai-send"
                    onClick={handleSendFromComposer}
                    disabled={isOutOfCredits}
                    aria-label="Send message"
                  >
                    <BaiIcon name="up" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="bai-send"
                    onClick={() => {
                      stopMentorSpeech();
                      setSpeakingMsgId(null);
                      setVoiceCallOpen(true);
                    }}
                    disabled={isOutOfCredits}
                    aria-label="Start voice call"
                  >
                    <BaiIcon name="wave" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        {isEmptyChat && <div className="bai-desktop-actions">{emptyChatActions}</div>}
        </div>
      </div>

      {/* Left Swipeable Sidebar Drawer */}
      <AiDrawerSidebar
        open={drawerOpen}
        activeMentor={mentorId}
        activeChatId={currentThread.chatId}
        chats={historyOwnerRef.current === historyOwner ? savedChats : []}
        creditsLeft={credits.creditsLeft}
        dailyLimit={credits.dailyLimit}
        isUnlimited={credits.isUnlimited}
        plan={credits.plan}
        userName={studentDisplayName}
        onClose={() => setDrawerOpen(false)}
        onNewChat={handleNewChat}
        onOpenMentors={() => openMentorPanel()}
        onOpenFormulaVault={() => {
          onClose();
          navigate('/dashboard/formulas');
        }}
        onOpenSaved={() => {
          onClose();
          navigate('/saved');
        }}
        onOpenSettings={() => {
          onClose();
          navigate('/settings');
        }}
        onUpgrade={() => {
          onClose();
          navigate('/dashboard/plan');
        }}
        onSelectChat={handleSelectSavedChat}
        onDeleteChat={(chatId) => {
          void handleDeleteSavedChat(chatId);
        }}
      />

      {/* Add to Chat: anchored on wide screens, swipe sheet on phones */}
      <AiResponsivePanel
        id="bai-add-panel"
        kind="add"
        label="Add to chat"
        closeLabel="Close add to chat"
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        anchor={panelAnchor}
        fallbackAnchor={addAnchorRef}
      >
          <div className="bai-sht">
            <h3 className="bai-d">Add to chat</h3>
          </div>

          <div className="bai-tiles">
            <button type="button" onClick={() => cameraInputRef.current?.click()}>
              <span className="bai-rb">
                <BaiIcon name="cam" />
              </span>
              <span>Camera</span>
            </button>
            <button type="button" onClick={() => photosInputRef.current?.click()}>
              <span className="bai-rb">
                <BaiIcon name="img" />
              </span>
              <span>Photos</span>
            </button>
            <button type="button" onClick={() => filesInputRef.current?.click()}>
              <span className="bai-rb">
                <BaiIcon name="file" />
              </span>
              <span>Files</span>
            </button>
          </div>

          <button
            type="button"
            className="bai-li"
            onClick={() => {
              openMentorPanel(voiceCallOpen ? panelAnchor ?? undefined : undefined);
            }}
          >
            <span className="bai-rb">
              <BaiIcon name="stack" />
            </span>
            <div>
              <strong>Add to mentor</strong>
              <small>
                {activeMentor.name} · {activeMentor.role}
              </small>
            </div>
            <BaiIcon name="arrow" />
          </button>

          <div className="bai-grp">
            <button
              type="button"
              className="bai-li"
              onClick={() => {
                setWebSearchEnabled((v) => {
                  const next = !v;
                  showToast(next ? 'Web reference preference on' : 'Web reference preference off');
                  return next;
                });
              }}
            >
              <span className="bai-rb">
                <BaiIcon name="globe" />
              </span>
              <div>
                <strong>Web search</strong>
                <small>Include official board & university references</small>
              </div>
              <span className={`bai-tg${webSearchEnabled ? ' on' : ''}`} />
            </button>

            <button
              type="button"
              className="bai-li"
              onClick={() => {
                setAddSheetOpen(false);
                onClose();
                navigate('/dashboard/formulas');
              }}
            >
              <span className="bai-rb">
                <BaiIcon name="fx" />
              </span>
              <div>
                <strong>Formula Vault</strong>
                <small>Browse verified board equations</small>
              </div>
              <BaiIcon name="arrow" />
            </button>

            <button
              type="button"
              className="bai-li"
              onClick={() => {
                const next = !saveHistoryEnabled;
                setSaveChatHistoryPref(uid, next);
                setTemporaryState({ uid, enabled: false });
                showToast(next ? 'Chat memory saved to your account' : 'Chat memory paused');
              }}
            >
              <span className="bai-rb">
                <BaiIcon name="brain" />
              </span>
              <div>
                <strong>Memory</strong>
                <small>Save conversations to your history</small>
              </div>
              <span className={`bai-tg${saveHistoryEnabled && !temporaryToggle ? ' on' : ''}`} />
            </button>
          </div>
      </AiResponsivePanel>

      {/* Select mentor */}
      <AiResponsivePanel
        id="bai-mentor-panel"
        kind="mentor"
        label="Select mentor"
        closeLabel="Close mentor picker"
        open={mentorSheetOpen}
        onClose={() => setMentorSheetOpen(false)}
        anchor={panelAnchor}
        fallbackAnchor={mentorAnchorRef}
      >
          <div className="bai-sht">
            <h3 className="bai-d">Select mentor</h3>
          </div>

          {AI_MENTORS.map((m) => {
            const locked = isMentorLockedForPlan(m.id, credits.plan, credits.isUnlimited);
            const reqPlan = getMentorRequiredPlan(m.id);
            const vp = MENTOR_VOICE_PROFILES[m.id] || MENTOR_VOICE_PROFILES[0];
            const isSelected = m.id === mentorId;

            return (
              <div
                key={m.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                className={`bai-mi${isSelected ? ' on' : ''}`}
                style={{ '--ac': m.accent } as React.CSSProperties}
                onClick={() => handlePickMentor(m.id)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    handlePickMentor(m.id);
                  }
                }}
              >
                <div className="bai-mi-av bai-d">{m.name[0]}</div>
                <div className="bai-mi-txt">
                  <strong>{m.name}</strong>
                  {reqPlan !== 'free' && (
                    <span className="bai-pl">{reqPlan === 'plus' ? 'Pro' : 'Plus'}</span>
                  )}
                  <small>
                    {m.role} · {vp.vibe} voice
                  </small>
                </div>
                <button
                  type="button"
                  className="bai-vp"
                  aria-label={`Preview ${m.name} voice`}
                  onClick={(e) => {
                    e.stopPropagation();
                    speakMentorText(
                      `Hi, I'm ${m.name}, your ${m.role.toLowerCase()}.`,
                      m.id,
                      voicePrefs
                    );
                  }}
                >
                  <BaiIcon name="vol" size={18} />
                </button>
                {locked ? (
                  <BaiIcon name="lock" size={18} />
                ) : isSelected ? (
                  <BaiIcon name="check" size={20} />
                ) : null}
              </div>
            );
          })}

          <p className="bai-note">
            Hamza and Mahnoor are included in Plus. Aisha is included in Pro.
          </p>

          <button
            type="button"
            className="bai-eff"
            onClick={() => {
              setMentorSheetOpen(false);
              setSpeedoOpen(true);
            }}
          >
            <span>Think harder</span>
            <b>{activeDepth.label}</b>
            <BaiIcon name="arrow" />
          </button>
      </AiResponsivePanel>

      {/* Think Harder Speedometer Sheet */}
      <AiSpeedometerSheet
        open={speedoOpen}
        anchor={panelAnchor}
        fallbackAnchor={mentorAnchorRef}
        selectedDepth={depthId}
        mentorId={mentorId}
        deepMaxUnlocked={credits.deepMaxUnlocked}
        onSelectDepth={(d) => setDepthId(d)}
        onLockedDepth={(label) => {
          showToast(`${label} depth requires Boardly Plus`);
          setUpgradeSheetState({
            open: true,
            reason: `${label} thinking unlocks deeper multi-step reasoning and exam-grade breakdowns on Boardly Plus and Pro.`,
          });
        }}
        onClose={() => setSpeedoOpen(false)}
      />

      {/* Full-Screen Voice Call */}
      <AiVoiceCallModal
        open={voiceCallOpen}
        mentorId={mentorId}
        firstName={firstName}
        voicePrefs={voicePrefs}
        onSendVoiceTurn={(question) =>
          sendMessageToMentor({
            text: question,
            stream: false,
          })
        }
        onOpenVoiceSettings={() => setVoiceSettingsOpen(true)}
        onOpenMentorPicker={openMentorPanel}
        onOpenAddSheet={openAddPanel}
        onClose={() => setVoiceCallOpen(false)}
      />

      {/* Voice Settings Carousel Sheet */}
      <AiVoiceSettingsSheet
        open={voiceSettingsOpen}
        selectedMentor={mentorId}
        plan={credits.plan}
        isUnlimited={credits.isUnlimited}
        voicePrefs={voicePrefs}
        onUpdateVoicePrefs={handleUpdateVoicePrefs}
        onSelectMentor={(id) => setMentorId(id)}
        onLockedMentor={(id) => openLockedMentorUpgrade(id)}
        onClose={() => setVoiceSettingsOpen(false)}
      />

      {/* Real Boardly Upgrade Sheet */}
      <AiUpgradeSheet
        open={upgradeSheetState.open}
        reason={upgradeSheetState.reason}
        currentPlan={credits.plan}
        onClose={() => setUpgradeSheetState({ open: false, reason: '' })}
        onUpgrade={() => {
          setUpgradeSheetState({ open: false, reason: '' });
          onClose();
          navigate('/dashboard/plan');
        }}
      />

      {/* Toast */}
      <div className={`bai-toast${toastMsg ? ' on' : ''}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </div>
  );

  return createPortal(content, document.body);
};

export const AiMentorsOverlay: React.FC<AiMentorsOverlayProps> = (props) => {
  const { user, isGuest, authStatus } = useAuth();
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  if (authStatus === 'loading') {
    return (
      <p className="mx-auto my-8 px-4 text-center text-sm text-[var(--text-muted)]" role="status">
        Loading AI Mentor…
      </p>
    );
  }
  if (!user || isGuest) {
    // This is page content, not a modal. Keep guest navigation interactive.
    return (
      <>
        <div className="mx-auto flex w-full max-w-lg justify-center px-4 py-8 sm:py-14">
          <section aria-labelledby="ai-account-gate-heading" className="w-full rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 text-center text-[var(--text)]">
            <h1 id="ai-account-gate-heading" className="text-2xl font-bold">AI Mentor requires an account</h1>
            <p className="mt-2 text-sm text-[var(--text-muted)]">Use a registered Boardly account before starting a chat.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button type="button" onClick={props.onClose} className="min-h-11 rounded-lg border border-[var(--border)] px-4 font-semibold cursor-pointer">Back</button>
              {isGuest ? (
                <button
                  type="button"
                  onClick={() => setUpgradeOpen(true)}
                  className="min-h-11 rounded-lg bg-[var(--accent)] px-4 font-semibold text-[var(--accent-contrast)] cursor-pointer"
                >
                  Create account
                </button>
              ) : (
                <a href="/login" className="inline-flex min-h-11 items-center rounded-lg bg-[var(--accent)] px-4 font-semibold text-[var(--accent-contrast)]">Sign in</a>
              )}
            </div>
          </section>
        </div>
        {isGuest && upgradeOpen && (
          <GuestUpgradeModal isOpen onClose={() => setUpgradeOpen(false)} onUpgraded={() => setUpgradeOpen(false)} />
        )}
      </>
    );
  }
  if (typeof document === 'undefined') return null;
  return <RegisteredAiMentorsOverlay {...props} />;
};

export default AiMentorsOverlay;
