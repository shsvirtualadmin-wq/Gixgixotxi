import React, { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useAuthGate } from '@/contexts/AuthGateContext';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  CheckCircle2,
  ArrowLeft,
  AlertCircle,
  LogIn,
  Clock,
  XCircle,
  Compass,
  Sparkles,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { BOARDLY_EXAMINER_SINGULAR, GRAND_LINE_NAME } from '@/constants/branding';
import { notifyApplicationSubmitted } from '@/services/emailNotificationService';
import { submitExaminerApplication } from '@/services/examinerService';
import { PageMeta } from '@/components/ui/PageMeta';

const SUBJECT_CHOICES = [
  'Physics',
  'Mathematics',
  'Chemistry',
  'Biology',
  'English',
  'Computer Science',
  'IQ / Analytical',
  'General / Full Mock',
];

const CLASS_LEVEL_CHOICES = [
  '9th / Matric Part 1',
  '10th / Matric Part 2',
  '11th / FSc Part 1 (HSSC-I)',
  '12th / FSc Part 2 (HSSC-II)',
  'O-Levels / A-Levels',
  'MDCAT / Entry Test',
  'NET / FAST / ECAT',
  'University Undergraduate',
];

interface FieldErrors {
  name?: string;
  subjects?: string;
  classLevel?: string;
  shortIntro?: string;
  sampleQuizIdea?: string;
}

interface ExistingStatus {
  status: 'pending' | 'approved' | 'rejected';
  appliedAt?: string;
  rejectionReason?: string;
  subjects?: string[];
  classLevel?: string;
  sampleQuizIdea?: string;
}

function normalizeStatus(raw: unknown): 'pending' | 'approved' | 'rejected' {
  const s = String(raw || 'pending').trim().toLowerCase();
  if (s === 'approved' || s === 'accepted') return 'approved';
  if (s === 'rejected' || s === 'declined') return 'rejected';
  return 'pending';
}

export function CaptainApplyPage() {
  const { user, profile, profileLoading, isCaptain } = useAuth();
  const { requireAuth } = useAuthGate();
  const navigate = useNavigate();

  const [name, setName] = useState(profile?.displayName || user?.displayName || '');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(['Physics']);
  const [customSubject, setCustomSubject] = useState('');
  const [classLevel, setClassLevel] = useState('12th / FSc Part 2 (HSSC-II)');
  const [shortIntro, setShortIntro] = useState('');
  const [sampleQuizIdea, setSampleQuizIdea] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [reapplying, setReapplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [existingApp, setExistingApp] = useState<ExistingStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  useEffect(() => {
    if (user) {
      setName((prev) => prev || profile?.displayName || user.displayName || '');
    }
  }, [user, profile?.displayName]);

  useEffect(() => {
    let isMounted = true;
    async function checkExisting() {
      if (!user) {
        setExistingApp(null);
        return;
      }
      setLoadingStatus(true);
      try {
        const [nakamaSnap, captainSnap] = await Promise.all([
          getDoc(doc(db, 'nakamaApplications', user.uid)).catch(() => null),
          getDoc(doc(db, 'captainApplications', user.uid)).catch(() => null),
        ]);
        if (!isMounted) return;

        const data = nakamaSnap?.exists()
          ? nakamaSnap.data()
          : captainSnap?.exists()
          ? captainSnap.data()
          : null;

        if (isCaptain) {
          setExistingApp({
            status: 'approved',
            appliedAt: data?.appliedAt?.toDate
              ? data.appliedAt.toDate().toLocaleDateString()
              : undefined,
            subjects: Array.isArray(data?.subjects) ? data.subjects : undefined,
            classLevel: data?.classLevel || data?.grade || undefined,
            sampleQuizIdea: data?.sampleQuizIdea || undefined,
          });
          return;
        }

        if (data) {
          const st = normalizeStatus(data.status);
          setExistingApp({
            status: st,
            appliedAt: data.appliedAt?.toDate
              ? data.appliedAt.toDate().toLocaleDateString()
              : data.createdAtMs
              ? new Date(Number(data.createdAtMs)).toLocaleDateString()
              : undefined,
            rejectionReason: data.rejectionReason ? String(data.rejectionReason) : undefined,
            subjects: Array.isArray(data.subjects) ? data.subjects : undefined,
            classLevel: data.classLevel || data.grade || undefined,
            sampleQuizIdea: data.sampleQuizIdea || undefined,
          });
        }
      } catch (err) {
        console.warn('[CaptainApply] Error checking existing application:', err);
      } finally {
        if (isMounted) setLoadingStatus(false);
      }
    }
    void checkExisting();
    return () => {
      isMounted = false;
    };
  }, [user, isCaptain]);

  const toggleSubject = (subj: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
    if (fieldErrors.subjects) {
      setFieldErrors((prev) => ({ ...prev, subjects: undefined }));
    }
  };

  const resolvedSubjects = (() => {
    const list = [...selectedSubjects];
    const extra = customSubject.trim();
    if (extra && !list.some((s) => s.toLowerCase() === extra.toLowerCase())) {
      list.push(extra);
    }
    return list;
  })();

  const validate = (): boolean => {
    const errs: FieldErrors = {};

    if (!name.trim() || name.trim().length < 2) {
      errs.name = 'Please enter your name (at least 2 characters).';
    }
    if (resolvedSubjects.length === 0) {
      errs.subjects = 'Select or enter at least one subject you want to host quizzes for.';
    }
    if (!classLevel.trim()) {
      errs.classLevel = 'Please choose your class level.';
    }
    if (!shortIntro.trim() || shortIntro.trim().length < 15) {
      errs.shortIntro = 'Write a short intro about your study background (at least 15 characters).';
    }
    if (!sampleQuizIdea.trim() || sampleQuizIdea.trim().length < 15) {
      errs.sampleQuizIdea =
        'Share a sample live quiz idea — topic, format, or target exam (at least 15 characters).';
    }

    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user) {
      requireAuth(`submit your ${BOARDLY_EXAMINER_SINGULAR} application`, undefined, '/examiner/apply');
      return;
    }
    if (submitting) return;
    if (!validate()) {
      setError('Please resolve the highlighted fields below before submitting.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setFieldErrors({});

    try {
      await submitExaminerApplication({
        uid: user.uid,
        displayName: name.trim(),
        email: (user.email || '').trim().toLowerCase(),
        track: classLevel.trim(),
        subjects: resolvedSubjects,
        classLevel: classLevel.trim(),
        pitch: shortIntro.trim(),
        sampleQuizIdea: sampleQuizIdea.trim(),
      });

      notifyApplicationSubmitted({
        applicationId: user.uid,
        studentUid: user.uid,
        programName: 'Boardly Examiner (Boardly Arena Quiz Host)',
        applicantName: name.trim(),
        applicantEmail: (user.email || '').trim().toLowerCase(),
        applicantPhone: '',
        institution: classLevel.trim(),
        city: resolvedSubjects.join(', '),
        statement: `${shortIntro.trim()}\n\nSample Quiz Idea: ${sampleQuizIdea.trim()}`,
        reviewPath: '/admin/applications',
      });

      setExistingApp({
        status: 'pending',
        appliedAt: new Date().toLocaleDateString(),
        subjects: resolvedSubjects,
        classLevel: classLevel.trim(),
        sampleQuizIdea: sampleQuizIdea.trim(),
      });
      setReapplying(false);
    } catch (err: unknown) {
      const eObj = err as { code?: string; message?: string };
      console.error('[CaptainApply] Submission error:', err);
      setError(
        eObj.code
          ? `[${eObj.code}] ${eObj.message || 'Could not submit your application right now.'}`
          : eObj.message || 'Could not submit your application right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const showStatusCard = Boolean(existingApp && !reapplying);

  return (
    <div className="max-w-[680px] mx-auto py-8 px-4 sm:px-6 pb-36 sm:pb-44">
      <PageMeta
        title="Apply to Become a Boardly Examiner — Boardly Arena Quiz Host"
        description="Apply to join the Boardly Examiners program and publish live practice quizzes on Boardly Arena."
        canonicalPath="/examiner/apply"
        noindex={true}
      />
      <Link
        to={user ? '/dashboard' : '/examiners'}
        className="glass-pill px-3.5 py-1.5 text-xs sm:text-sm text-[var(--muted)] hover:text-[var(--text)] transition-colors mb-6 cursor-pointer inline-flex items-center gap-1.5"
        style={{ fontFamily: 'var(--font-heading)' }}
      >
        <ArrowLeft size={16} />
        {user ? 'Back to Dashboard' : 'Back to Boardly Examiners'}
      </Link>

      {/* Not logged in notice */}
      {!profileLoading && !user && (
        <div className="glass-card p-6 mb-6 rounded-[24px] border-[var(--warning-border)] bg-[var(--warning-bg)]">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-full bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center justify-center text-[var(--warning)] shrink-0 mt-0.5">
              <AlertCircle size={20} />
            </div>
            <div className="flex-1">
              <h3 className="font-heading font-bold text-sm sm:text-base text-[var(--text)]">
                Sign In Required to Apply
              </h3>
              <p className="text-xs sm:text-sm text-[var(--muted)] mt-1 leading-relaxed">
                Become a Boardly Examiner: create live quizzes and earn up to 5,000 Kobans per month. Sign in with your student account to submit your application.
              </p>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() =>
                    requireAuth(`apply for ${BOARDLY_EXAMINER_SINGULAR}`, undefined, '/examiner/apply')
                  }
                  className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold cursor-pointer"
                >
                  <LogIn size={14} />
                  <span>Sign In to Continue</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Status Card (Pending / Approved / Rejected) */}
      {showStatusCard && existingApp ? (
        <div className="glass-panel text-center items-center py-10 px-6 rounded-[32px] flex flex-col">
          <div
            className={`w-16 h-16 rounded-full border flex items-center justify-center mb-3 ${
              existingApp.status === 'approved'
                ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success)]'
                : existingApp.status === 'rejected'
                ? 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger)]'
                : 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning)]'
            }`}
          >
            {existingApp.status === 'approved' ? (
              <CheckCircle2 size={32} />
            ) : existingApp.status === 'rejected' ? (
              <XCircle size={32} />
            ) : (
              <Clock size={32} />
            )}
          </div>

          <h2
            className="text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight font-dot"
            style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
          >
            {existingApp.status === 'approved'
              ? 'You are an Approved Boardly Examiner!'
              : existingApp.status === 'rejected'
              ? 'Application Not Approved'
              : 'Application Received — Under Review'}
          </h2>

          <div className="inline-flex items-center gap-2 mt-3 mb-2">
            <span
              className={`glass-pill px-3.5 py-1 text-xs font-semibold uppercase tracking-wider ${
                existingApp.status === 'approved'
                  ? 'text-[var(--success)] border-[var(--success-border)] bg-[var(--success-bg)]'
                  : existingApp.status === 'rejected'
                  ? 'text-[var(--danger)] border-[var(--danger-border)] bg-[var(--danger-bg)]'
                  : 'text-[var(--warning)] border-[var(--warning-border)] bg-[var(--warning-bg)]'
              }`}
            >
              Status: {existingApp.status}
            </span>
          </div>

          <p className="text-sm text-[var(--muted)] max-w-md mt-2 leading-relaxed">
            {existingApp.status === 'approved'
              ? `Open your Examiner Panel to create live quizzes on ${GRAND_LINE_NAME}, track live participants and leaderboards, and view your monthly Koban grants (up to 5,000 Kobans/month).`
              : existingApp.status === 'rejected'
              ? existingApp.rejectionReason ||
                'Your previous Boardly Examiner application was not approved. You can update your sample quiz idea and re-apply below.'
              : `Thank you, ${name || user?.displayName || 'student'}. Our team reviews Boardly Examiner quiz-host applications and updates your status automatically.`}
          </p>

          {existingApp.subjects && existingApp.subjects.length > 0 && (
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {existingApp.subjects.map((s) => (
                <span
                  key={s}
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text)]"
                >
                  {s}
                </span>
              ))}
            </div>
          )}

          <div className="pt-6 w-full max-w-xs flex flex-col gap-2.5">
            {existingApp.status === 'approved' ? (
              <button
                type="button"
                onClick={() => navigate('/dashboard/examiner')}
                className="btn-primary w-full cursor-pointer inline-flex items-center justify-center gap-2"
                style={{ height: '52px' }}
              >
                <Compass size={16} />
                <span>Open Examiner Panel</span>
              </button>
            ) : existingApp.status === 'rejected' ? (
              <button
                type="button"
                onClick={() => setReapplying(true)}
                className="btn-primary w-full cursor-pointer"
                style={{ height: '52px' }}
              >
                Update &amp; Re-Apply
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="btn-secondary w-full cursor-pointer"
              style={{ height: '48px' }}
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      ) : (
        <div className="glass-panel p-6 sm:p-8 rounded-[32px] relative">
          <div>
            <div className="section-chip section-chip-red mb-3">
              <Sparkles size={12} className="text-[#D71921]" />
              <span>Boardly Arena Live Quiz Host</span>
            </div>
            <h1
              className="text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight font-dot"
              style={{ fontFamily: 'var(--font-dot)', letterSpacing: '0.01em' }}
            >
              Apply for {BOARDLY_EXAMINER_SINGULAR}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--muted)] mt-2 leading-relaxed font-medium">
              Become a Boardly Examiner: create live quizzes and earn up to 5,000 Kobans per month.
            </p>
          </div>

          {error && (
            <div className="p-4 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-xs text-[var(--danger)] flex items-start gap-2.5 my-3">
              <AlertCircle size={16} className="text-[var(--danger)] shrink-0 mt-0.5" />
              <div className="flex-1 break-words">
                <span className="font-bold text-[var(--danger)]">Error: </span>
                {error}
              </div>
            </div>
          )}

          {loadingStatus ? (
            <div className="py-10 text-center text-xs text-[var(--muted)]">
              Checking your application status...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-5" noValidate>
              {/* 1. Name */}
              <div className="flex flex-col gap-1.5 text-left">
                <label
                  className="text-xs font-semibold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  Name <span className="text-[var(--red)]">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: undefined }));
                  }}
                  placeholder="e.g. Ayesha Khan"
                  className={`w-full rounded-2xl bg-[var(--input-bg)] border px-4 text-sm text-[var(--text)] placeholder-[var(--muted)] focus:outline-none ${
                    fieldErrors.name ? 'border-[var(--danger)]' : 'border-[var(--input-border)]'
                  }`}
                  style={{ height: '50px' }}
                />
                {fieldErrors.name && (
                  <p className="text-[11px] text-[var(--red)] font-medium">{fieldErrors.name}</p>
                )}
              </div>

              {/* 2. Subject(s) */}
              <div className="flex flex-col gap-2 text-left">
                <label
                  className="text-xs font-semibold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  Subject(s) <span className="text-[var(--red)]">*</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {SUBJECT_CHOICES.map((subj) => {
                    const active = selectedSubjects.includes(subj);
                    return (
                      <button
                        key={subj}
                        type="button"
                        onClick={() => toggleSubject(subj)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D71921] border-[#D71921] text-white'
                            : 'bg-[var(--input-bg)] border-[var(--input-border)] text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {subj}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={customSubject}
                  onChange={(e) => {
                    setCustomSubject(e.target.value);
                    if (fieldErrors.subjects) setFieldErrors((p) => ({ ...p, subjects: undefined }));
                  }}
                  placeholder="Optional: add another subject (e.g. Organic Chemistry)"
                  className="w-full rounded-2xl bg-[var(--input-bg)] border border-[var(--input-border)] px-4 text-xs text-[var(--text)] placeholder-[var(--muted)] focus:outline-none"
                  style={{ height: '42px' }}
                />
                {fieldErrors.subjects && (
                  <p className="text-[11px] text-[var(--red)] font-medium">{fieldErrors.subjects}</p>
                )}
              </div>

              {/* 3. Class level */}
              <div className="flex flex-col gap-1.5 text-left">
                <label
                  className="text-xs font-semibold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  Class Level <span className="text-[var(--red)]">*</span>
                </label>
                <select
                  value={classLevel}
                  onChange={(e) => {
                    setClassLevel(e.target.value);
                    if (fieldErrors.classLevel)
                      setFieldErrors((p) => ({ ...p, classLevel: undefined }));
                  }}
                  className={`w-full rounded-2xl bg-[var(--input-bg)] border px-4 text-sm text-[var(--text)] focus:outline-none ${
                    fieldErrors.classLevel ? 'border-[var(--danger)]' : 'border-[var(--input-border)]'
                  }`}
                  style={{ height: '50px' }}
                >
                  {CLASS_LEVEL_CHOICES.map((lvl) => (
                    <option key={lvl} value={lvl} className="bg-[var(--surface)] text-[var(--text-primary)]">
                      {lvl}
                    </option>
                  ))}
                </select>
                {fieldErrors.classLevel && (
                  <p className="text-[11px] text-[var(--red)] font-medium">
                    {fieldErrors.classLevel}
                  </p>
                )}
              </div>

              {/* 4. Short intro */}
              <div className="flex flex-col gap-1.5 text-left">
                <label
                  className="text-xs font-semibold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  Short Intro <span className="text-[var(--red)]">*</span>
                </label>
                <textarea
                  rows={3}
                  value={shortIntro}
                  onChange={(e) => {
                    setShortIntro(e.target.value);
                    if (fieldErrors.shortIntro)
                      setFieldErrors((p) => ({ ...p, shortIntro: undefined }));
                  }}
                  placeholder="Tell us about your academic background, strong subjects, and why you want to host live quizzes on Boardly Arena..."
                  className={`w-full rounded-2xl bg-[var(--input-bg)] border p-4 text-sm text-[var(--text)] placeholder-[var(--muted)] focus:outline-none ${
                    fieldErrors.shortIntro ? 'border-[var(--danger)]' : 'border-[var(--input-border)]'
                  }`}
                />
                {fieldErrors.shortIntro && (
                  <p className="text-[11px] text-[var(--red)] font-medium">
                    {fieldErrors.shortIntro}
                  </p>
                )}
              </div>

              {/* 5. Sample quiz idea */}
              <div className="flex flex-col gap-1.5 text-left">
                <label
                  className="text-xs font-semibold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)' }}
                >
                  Sample Quiz Idea <span className="text-[var(--red)]">*</span>
                </label>
                <textarea
                  rows={3}
                  value={sampleQuizIdea}
                  onChange={(e) => {
                    setSampleQuizIdea(e.target.value);
                    if (fieldErrors.sampleQuizIdea)
                      setFieldErrors((p) => ({ ...p, sampleQuizIdea: undefined }));
                  }}
                  placeholder="e.g. 25-MCQ timed Physics Electrostatics & Capacitors sprint for NET/MDCAT with step-by-step explanations..."
                  className={`w-full rounded-2xl bg-[var(--input-bg)] border p-4 text-sm text-[var(--text)] placeholder-[var(--muted)] focus:outline-none ${
                    fieldErrors.sampleQuizIdea ? 'border-[var(--danger)]' : 'border-[var(--input-border)]'
                  }`}
                />
                {fieldErrors.sampleQuizIdea && (
                  <p className="text-[11px] text-[var(--red)] font-medium">
                    {fieldErrors.sampleQuizIdea}
                  </p>
                )}
              </div>

              {/* Submit */}
              <div className="relative z-20 pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="relative overflow-hidden btn-primary w-full cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed z-20 shadow-lg flex items-center justify-center px-4"
                  style={{ height: '52px' }}
                >
                  <span>
                    {submitting
                      ? 'Submitting...'
                      : `Submit ${BOARDLY_EXAMINER_SINGULAR} Application`}
                  </span>
                  {submitting && <ButtonLineLoader />}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

export default CaptainApplyPage;
