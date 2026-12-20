import { SheetDismissGrip } from '@/components/ui/SheetDismissGrip';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CommonsFileAttachment, CommonsPost } from '@/types/commons';
import { createCommonsPost, PostQuotaError } from '@/services/commonsService';
import {
  rollbackUploadedPostFiles,
  uploadCommonsAttachment,
  validateCommonsFile,
} from '@/services/commonsUploadService';
import {
  COMPOSER_SUBJECT_NAMES,
  FORMULA_SNIPPETS,
  formatFileSize,
  nameHue,
  resolveSubjectTheme,
  shortUniversityLabel,
} from './commonsTheme';
import { CommonsIcon } from './CommonsIcons';
import { CommonsMathText } from './CommonsMathText';
import type { CommonsPickerConfig } from './CommonsPickerSheet';
import { UserAvatar } from '@/components/ui/UserAvatar';

export interface ComposerInitialState {
  isStory?: boolean;
  subject?: string | null;
  classOrUni?: string | null;
  isDoubt?: boolean;
  isAnonymous?: boolean;
  text?: string;
  triggerPicker?: 'photo' | 'file' | null;
}

interface LocalAttachment {
  id: string;
  kind: 'image' | 'file';
  file: File;
  previewUrl?: string;
  name: string;
  sizeLabel: string;
}

interface CommonsComposerSheetProps {
  isOpen: boolean;
  initialState?: ComposerInitialState | null;
  currentUser: {
    uid: string;
    email?: string | null;
    displayName: string;
    equippedAvatar?: string | null;
    avatarUrl?: string | null;
    frame?: string | null;
    role?: string | null;
    customRole?: string | null;
  } | null;
  onClose: () => void;
  onOpenPicker: (config: CommonsPickerConfig) => void;
  onCreated: (post: CommonsPost, isStory: boolean) => void;
  onToast: (msg: string) => void;
}

function generatePostId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }
  return `post_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export const CommonsComposerSheet: React.FC<CommonsComposerSheetProps> = ({
  isOpen,
  initialState,
  currentUser,
  onClose,
  onOpenPicker,
  onCreated,
  onToast,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isStory, setIsStory] = useState(false);
  const [text, setText] = useState('');
  const [subject, setSubject] = useState<string | null>(null);
  const [classOrUni, setClassOrUni] = useState<string | null>(null);
  const [isDoubt, setIsDoubt] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [useSubjectPfp, setUseSubjectPfp] = useState(false);
  const [showFxBar, setShowFxBar] = useState(false);
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Clean up object URLs on unmount / close
  const revokeAllPreviews = React.useCallback((list: LocalAttachment[]) => {
    list.forEach((a) => {
      if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setIsStory(Boolean(initialState?.isStory));
    setText(initialState?.text || '');
    setSubject(initialState?.subject || null);
    setClassOrUni(initialState?.classOrUni || null);
    setIsDoubt(Boolean(initialState?.isDoubt));
    setIsAnonymous(Boolean(initialState?.isAnonymous));
    setUseSubjectPfp(false);
    setShowFxBar(false);
    setAttachments((prev) => {
      revokeAllPreviews(prev);
      return [];
    });
    setSubmitting(false);

    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
      if (initialState?.triggerPicker === 'photo') {
        imageInputRef.current?.click();
      } else if (initialState?.triggerPicker === 'file') {
        fileInputRef.current?.click();
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [isOpen, initialState, revokeAllPreviews]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(130, el.scrollHeight)}px`;
  }, [text, isOpen]);

  const handleRequestClose = () => {
    if (submitting) return;
    if (text.trim() || attachments.length > 0) {
      onOpenPicker({
        mode: 'simple',
        title: isStory ? 'Discard story?' : 'Discard post?',
        items: [isStory ? 'Discard story' : 'Discard post', 'Keep editing'],
        dangerFirst: true,
        onSelect: (choice) => {
          if (choice.startsWith('Discard')) {
            revokeAllPreviews(attachments);
            setAttachments([]);
            onClose();
          }
        },
      });
    } else {
      onClose();
    }
  };

  // Expose tryClose via a window event so parent Escape handler uses the same discard guard
  useEffect(() => {
    if (!isOpen) return;
    const handler = () => handleRequestClose();
    window.addEventListener('boardly:commons-composer-escape', handler);
    return () => window.removeEventListener('boardly:commons-composer-escape', handler);
  });

  if (!isOpen || typeof document === 'undefined') return null;

  const displayName = currentUser?.displayName || 'Student';
  const subjectTheme = subject ? resolveSubjectTheme(subject) : null;
  const hasContent = Boolean(text.trim() || attachments.length > 0);
  const showFormulaPreview = /\$/.test(text);

  const handleFilesSelected = (files: FileList | null, kind: 'image' | 'file') => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files).slice(0, kind === 'image' ? 4 : 5);
    const added: LocalAttachment[] = [];

    for (const file of incoming) {
      if (attachments.length + added.length >= 5) {
        onToast('Maximum 5 attachments per post');
        break;
      }
      const check = validateCommonsFile(file);
      if (!check.valid) {
        onToast(check.reason || `Cannot attach ${file.name}`);
        continue;
      }
      added.push({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        file,
        previewUrl: kind === 'image' ? URL.createObjectURL(file) : undefined,
        name: file.name,
        sizeLabel: formatFileSize(file.size),
      });
    }

    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added]);
    }
  };

  const insertFormula = (latex: string) => {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => `${prev}$${latex}$`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const snippet = `$${latex}$`;
    const next = text.slice(0, start) + snippet + text.slice(end);
    setText(next);
    window.setTimeout(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    }, 10);
  };

  const publishWithSubject = async (chosenSubject: string) => {
    if (!currentUser?.uid) {
      onToast('Please sign in to post');
      return;
    }
    if (submitting) return;
    setSubmitting(true);

    const postId = generatePostId();
    const uploadedKeys: string[] = [];
    const uploadedFiles: CommonsFileAttachment[] = [];

    try {
      for (const att of attachments) {
        const res = await uploadCommonsAttachment({
          file: att.file,
          postId,
          userId: currentUser.uid,
          isImage: att.kind === 'image',
        });
        if (res.r2Key) uploadedKeys.push(res.r2Key);
        uploadedFiles.push(res);
      }

      const trimmed = text.trim();
      const firstLine = trimmed.split('\n')[0]?.trim() || '';
      const cleanTitleSource = firstLine || trimmed;
      const derivedTitle =
        cleanTitleSource.length > 72
          ? `${cleanTitleSource.slice(0, 69)}…`
          : cleanTitleSource ||
            (uploadedFiles.length > 0
              ? `Shared ${uploadedFiles[0].name}`
              : `${chosenSubject} ${isStory ? 'story' : 'note'}`);

      // Extract #hashtags from text + add internal markers for story / subject-pfp
      const extractedTags = Array.from(
        new Set(
          (trimmed.match(/#([a-zA-Z0-9_]{2,28})/g) || []).map((t) => t.slice(1))
        )
      );
      if (isStory) extractedTags.push('commons-story');
      if (useSubjectPfp) extractedTags.push('subject-pfp');

      const postType = isStory
        ? 'formula_sheet'
        : isDoubt
        ? 'doubt'
        : 'notes';

      const created = await createCommonsPost({
        postId,
        currentUser: {
          uid: currentUser.uid,
          email: currentUser.email,
          displayName: currentUser.displayName,
          equippedAvatar: currentUser.equippedAvatar || currentUser.avatarUrl || null,
          frame: currentUser.frame,
          role: currentUser.role,
          customRole: currentUser.customRole,
        },
        type: postType,
        title: derivedTitle,
        description:
          trimmed ||
          `Shared ${uploadedFiles.map((f) => f.name).join(', ')}`,
        subject: chosenSubject,
        chapter: 'General',
        target: classOrUni || 'General',
        classLevel: classOrUni || undefined,
        tags: extractedTags,
        files: uploadedFiles,
        isAnonymous,
      });

      revokeAllPreviews(attachments);
      setAttachments([]);
      onCreated(created.post, isStory);
      onClose();
      onToast(isStory ? 'Story shared' : isDoubt ? 'Doubt posted' : 'Posted to Commons');
    } catch (err: unknown) {
      if (uploadedKeys.length > 0) {
        void rollbackUploadedPostFiles(uploadedKeys, postId);
      }
      if (err instanceof PostQuotaError) {
        onToast(err.message);
      } else {
        onToast(err instanceof Error ? err.message : 'Failed to publish post');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostClick = () => {
    if (!hasContent || submitting) return;
    if (!subject) {
      onOpenPicker({
        mode: 'simple',
        title: isStory ? 'Pick a subject for your story' : 'Pick a subject for your post',
        items: [...COMPOSER_SUBJECT_NAMES],
        selected: null,
        onSelect: (chosen) => {
          setSubject(chosen);
          void publishWithSubject(chosen);
        },
      });
      return;
    }
    void publishWithSubject(subject);
  };

  return createPortal(
    <div
      className="cm-portal cm-sh on"
      data-boardly-swipe-panel="enter"
      role="dialog"
      aria-modal="true"
      aria-label={isStory ? 'New story' : 'New post'}
      style={{ '--cm-ac': 'var(--cm-red)' } as React.CSSProperties}
    >
      <SheetDismissGrip label={isStory ? 'Close story draft' : 'Close post draft'}
        onDismiss={handleRequestClose} disabled={submitting} guard={hasContent} />
      <div className="cm-shb">
        <div className="cm-d cm-tt">{isStory ? 'New story' : 'New post'}</div>
      </div>

      <div className="cm-shm">
        {/* Identity Preview */}
        <div className="cm-idn">
          {isAnonymous ? (
            <div className="cm-av lg an" aria-hidden="true">
              <CommonsIcon name="anon" size={24} />
            </div>
          ) : useSubjectPfp && subjectTheme ? (
            <div
              className={`cm-sb cm-t cm-i-${subjectTheme.idleAnim}`}
              style={
                {
                  '--cm-ac': subjectTheme.color,
                  width: 52,
                  height: 52,
                } as React.CSSProperties
              }
            >
              <span>{subjectTheme.glyph}</span>
            </div>
          ) : (
            <div className="cm-pfp lg cm-pfp-host">
              <UserAvatar
                user={
                  currentUser || {
                    displayName,
                  }
                }
                size={52}
                preferExplicitProps={Boolean(
                  currentUser?.equippedAvatar || currentUser?.avatarUrl
                )}
              />
            </div>
          )}
          <div>
            <b>{isAnonymous ? 'Anonymous' : displayName}</b>
            <small>
              {isAnonymous
                ? 'Your name is hidden from students'
                : isStory
                ? 'Sharing a study story to Commons'
                : 'Posting to Commons · visible to all students'}
            </small>
          </div>
        </div>

        {/* Picker & Toggle Chips */}
        <div className="cm-cw">
          <button
            type="button"
            className={`cm-ch ${subject ? 'k' : ''}`}
            onClick={() =>
              onOpenPicker({
                mode: 'simple',
                title: 'Subject',
                items: [...COMPOSER_SUBJECT_NAMES],
                selected: subject,
                onSelect: (v) => setSubject(v),
              })
            }
          >
            <CommonsIcon name="book" size={18} />
            <span>{subject || 'Subject'}</span>
            <CommonsIcon name="dn" size={16} />
          </button>

          <button
            type="button"
            className={`cm-ch ${classOrUni ? 'k' : ''}`}
            onClick={() =>
              onOpenPicker({
                mode: 'university',
                selected: classOrUni,
                includeAllOption: false,
                onSelect: (v) => setClassOrUni(v),
              })
            }
          >
            <CommonsIcon name="uni" size={18} />
            <span>{classOrUni ? shortUniversityLabel(classOrUni) : 'Class / Uni'}</span>
            <CommonsIcon name="dn" size={16} />
          </button>

          {!isStory && (
            <button
              type="button"
              className={`cm-ch ${isDoubt ? 'on' : ''}`}
              aria-pressed={isDoubt}
              onClick={() => setIsDoubt((v) => !v)}
            >
              <CommonsIcon name="doubt" size={18} />
              <span>Doubt</span>
            </button>
          )}

          <button
            type="button"
            className={`cm-ch ${isAnonymous ? 'k' : ''}`}
            aria-pressed={isAnonymous}
            onClick={() => {
              const next = !isAnonymous;
              setIsAnonymous(next);
              onToast(next ? 'Posting anonymously' : 'Posting as yourself');
            }}
          >
            <CommonsIcon name="anon" size={18} />
            <span>Anonymous</span>
          </button>

          {!isStory && (
            <button
              type="button"
              className={`cm-ch ${useSubjectPfp ? 'k' : ''}`}
              aria-pressed={useSubjectPfp}
              onClick={() => setUseSubjectPfp((v) => !v)}
            >
              <CommonsIcon name="book" size={18} />
              <span>Subject PFP</span>
            </button>
          )}
        </div>

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          className="cm-ta"
          rows={3}
          aria-label="Post text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            isStory
              ? 'Write a quick formula, trick, or 1-line summary…'
              : isDoubt
              ? 'Ask your doubt. Add the question number if it’s from a paper.'
              : 'What do you want to share?'
          }
        />

        {/* Formula Toolbar */}
        {showFxBar && (
          <div className="cm-fxp" aria-label="Insert formula symbol">
            {FORMULA_SNIPPETS.map(([label, latex]) => (
              <button
                key={label}
                type="button"
                onClick={() => insertFormula(latex)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Live LaTeX Preview */}
        {showFormulaPreview && (
          <div className="cm-pre" aria-label="Formula preview">
            <CommonsMathText text={text} livePreview />
          </div>
        )}

        {/* Attachments */}
        {attachments.length > 0 && (
          <div className="cm-atts">
            {attachments.map((att) =>
              att.kind === 'image' && att.previewUrl ? (
                <div key={att.id} className="cm-at">
                  <img src={att.previewUrl} alt={att.name} />
                  <button
                    type="button"
                    className="cm-xb"
                    aria-label={`Remove ${att.name}`}
                    onClick={() => {
                      if (att.previewUrl) URL.revokeObjectURL(att.previewUrl);
                      setAttachments((prev) => prev.filter((a) => a.id !== att.id));
                    }}
                  >
                    <CommonsIcon name="x" size={14} />
                  </button>
                </div>
              ) : (
                <div key={att.id} className="cm-at f">
                  <CommonsIcon name="file" size={24} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <b
                      style={{
                        display: 'block',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {att.name}
                    </b>
                    <small>{att.sizeLabel}</small>
                  </div>
                  <button
                    type="button"
                    className="cm-xb"
                    aria-label={`Remove ${att.name}`}
                    onClick={() =>
                      setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                    }
                  >
                    <CommonsIcon name="x" size={14} />
                  </button>
                </div>
              )
            )}
          </div>
        )}

        {attachments.length === 0 && (
          <div className="cm-hint">
            Tip: write formulas between $ signs, like $T=2\pi\sqrt&#123;L/g&#125;$, or tap fx.
            {!isStory ? ' Subject PFP swaps your profile picture for the subject icon.' : ''}
          </div>
        )}
      </div>

      {/* Bottom Toolbar & Post Button */}
      <div className="cm-foot">
        <div className="cm-tl">
          <button
            type="button"
            className="cm-tn"
            aria-label="Add photo"
            onClick={() => imageInputRef.current?.click()}
          >
            <CommonsIcon name="photo" size={22} />
          </button>
          <button
            type="button"
            className="cm-tn"
            aria-label="Attach file"
            onClick={() => fileInputRef.current?.click()}
          >
            <CommonsIcon name="file" size={22} />
          </button>
          {!isStory && (
            <button
              type="button"
              className={`cm-tn ${isDoubt ? 'on' : ''}`}
              aria-label="Doubt"
              aria-pressed={isDoubt}
              onClick={() => setIsDoubt((v) => !v)}
            >
              <CommonsIcon name="doubt" size={22} />
            </button>
          )}
          <button
            type="button"
            className={`cm-tn ${isAnonymous ? 'k' : ''}`}
            aria-label="Anonymous"
            aria-pressed={isAnonymous}
            onClick={() => {
              const next = !isAnonymous;
              setIsAnonymous(next);
              onToast(next ? 'Posting anonymously' : 'Posting as yourself');
            }}
          >
            <CommonsIcon name="anon" size={22} />
          </button>
          <button
            type="button"
            className={`cm-tn ${showFxBar ? 'on' : ''}`}
            aria-label="Formula toolbar"
            aria-pressed={showFxBar}
            onClick={() => setShowFxBar((v) => !v)}
          >
            <i style={{ fontFamily: 'Georgia, serif', fontWeight: 700, fontSize: 17 }}>
              fx
            </i>
          </button>
        </div>

        <button
          type="button"
          className="cm-pb"
          disabled={!hasContent || submitting}
          onClick={handlePostClick}
        >
          {submitting ? '…' : isStory ? 'Share' : 'Post'}
        </button>
      </div>

      {/* Hidden File Inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        hidden
        onChange={(e) => {
          handleFilesSelected(e.target.files, 'image');
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.doc,.docx,application/pdf"
        multiple
        hidden
        onChange={(e) => {
          handleFilesSelected(e.target.files, 'file');
          e.target.value = '';
        }}
      />
    </div>,
    document.body
  );
};
