import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import {
  createCertificateShareLink,
  downloadCertificateFile,
  fetchMyCertificates,
  type StudentCertificateRecord,
} from '@/services/certificateService';
import { getMyTestAttempts } from '@/services/ambassadorTestService';
import { formatCertificateDate } from '@/lib/certificateRenderer';
import { readSwrCache, writeSwrCache } from '@/lib/swrCache';
import { DashboardIcon } from './DashboardIcons';

const CERTIFICATES_CACHE_KEY = 'certificates:my:v2';

function formatPositionTag(rank: number | undefined): string {
  const n = Math.max(1, Math.floor(Number(rank || 1)));
  const mod100 = n % 100;
  let suffix = 'TH';
  if (mod100 < 11 || mod100 > 13) {
    if (n % 10 === 1) suffix = 'ST';
    else if (n % 10 === 2) suffix = 'ND';
    else if (n % 10 === 3) suffix = 'RD';
  }
  return `${n}${suffix} POSITION · NATIONAL MERIT`;
}

function formatIssuedDisplay(cert: StudentCertificateRecord): string {
  if (cert.issuedDate && cert.issuedDate.trim()) return cert.issuedDate.trim();
  if (cert.issuedAt) return formatCertificateDate(cert.issuedAt);
  return '—';
}

interface CertificateCarouselCardProps {
  cert: StudentCertificateRecord;
  onToast: (msg: string) => void;
}

const CertificateCarouselCard = memo(function CertificateCarouselCard({
  cert,
  onToast,
}: CertificateCarouselCardProps) {
  const navigate = useNavigate();
  const [imgError, setImgError] = useState(false);
  const [busyAction, setBusyAction] = useState<'pdf' | 'png' | 'share' | null>(null);

  const serial = cert.serialNumber || cert.serial || '—';
  const title = cert.testTitle || cert.grandLineTitle || 'Boardly Certificate';
  const score = Math.max(0, Number(cert.scoreObtained ?? cert.score ?? 0));
  const total = Math.max(0, Number(cert.totalMarks ?? cert.totalQuestions ?? 0));
  const pct =
    total > 0
      ? Math.max(0, Math.min(100, Math.round((score / total) * 100)))
      : Math.max(0, Math.min(100, Math.round(Number(cert.percentage ?? 0))));
  const scoreLabel = total > 0 ? `${score}/${total} (${pct}%)` : `${pct}%`;
  const issuedDisplay = formatIssuedDisplay(cert);
  const imgUrl = (cert.previewPngUrl || cert.downloadPngUrl || '').trim() || null;

  useEffect(() => {
    setImgError(false);
  }, [imgUrl]);

  const handleDownload = useCallback(
    async (format: 'pdf' | 'png') => {
      if (busyAction) return;
      setBusyAction(format);
      onToast(format === 'pdf' ? 'Preparing PDF' : 'Preparing PNG');
      try {
        await downloadCertificateFile({
          certificateId: cert.id,
          serial,
          format,
          signedUrl: format === 'pdf' ? cert.downloadPdfUrl : cert.downloadPngUrl,
          certificate: cert,
        });
      } catch {
        onToast(`Could not download ${format.toUpperCase()}`);
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, cert, onToast, serial]
  );

  const handleShare = useCallback(async () => {
    if (busyAction) return;
    setBusyAction('share');
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://boardly.cfd';
      let shareUrl = `${origin}/verify/${encodeURIComponent(serial)}`;
      try {
        const res = await createCertificateShareLink(cert.id);
        if (res?.verifyUrl) shareUrl = res.verifyUrl;
      } catch {
        // Fallback to direct verify URL
      }

      if (navigator.share) {
        try {
          await navigator.share({
            title: `${title} — Boardly Certificate`,
            text: `Verified Boardly Certificate (${serial})`,
            url: shareUrl,
          });
          onToast('Certificate shared');
          return;
        } catch {
          // User canceled or unsupported — fall through to clipboard
        }
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        onToast('Share link copied');
      } else {
        onToast('Verification link ready');
      }
    } catch {
      onToast('Could not copy share link');
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, cert.id, onToast, serial, title]);

  const handleVerify = useCallback(() => {
    onToast('Opening verification');
    navigate(`/verify/${encodeURIComponent(serial)}`);
  }, [navigate, onToast, serial]);

  return (
    <article className="db-c db-cert">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <span className="db-ct">{formatPositionTag(cert.rank)}</span>
        <button
          type="button"
          className="db-ch db-verify-btn"
          onClick={handleVerify}
        >
          Verify
        </button>
      </div>

      <b
        style={{
          display: 'block',
          marginTop: 8,
          fontSize: 18,
          lineHeight: 1.2,
          color: 'var(--db-ink)',
        }}
      >
        {title}
      </b>
      <small
        style={{
          display: 'block',
          marginTop: 2,
          color: 'var(--db-mut)',
          fontSize: 12,
          lineHeight: 1.35,
        }}
      >
        SERIAL {serial} · ISSUED {issuedDisplay} · SCORE {scoreLabel}
      </small>

      {/* Admin-uploaded certificate preview: displayed strictly as-is (object-fit: contain), never redrawn */}
      <div className="db-cs">
        {imgUrl && !imgError ? (
          <img
            src={imgUrl}
            alt={`Certificate ${title}`}
            loading="lazy"
            decoding="async"
            onError={() => setImgError(true)}
          />
        ) : (
          <span className="db-ph">
            {imgError
              ? 'Certificate could not load'
              : 'Admin-uploaded certificate shows here'}
          </span>
        )}
      </div>

      <div className="db-cb">
        <button
          type="button"
          className="db-r"
          disabled={busyAction !== null}
          onClick={() => void handleDownload('pdf')}
        >
          <DashboardIcon name="dl" size={16} />
          PDF
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleDownload('png')}
        >
          <DashboardIcon name="dl" size={16} />
          PNG
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleShare()}
        >
          <DashboardIcon name="share" size={16} />
          Share
        </button>
      </div>
    </article>
  );
});

interface DashboardCertificatesCarouselProps {
  onToast: (msg: string) => void;
}

export const DashboardCertificatesCarousel = memo(function DashboardCertificatesCarousel({
  onToast,
}: DashboardCertificatesCarouselProps) {
  const { user, profile, isGuest } = useAuth();
  const initialCached = useMemo(
    () => readSwrCache<StudentCertificateRecord[]>(CERTIFICATES_CACHE_KEY),
    []
  );
  const [certificates, setCertificates] = useState<StudentCertificateRecord[]>(
    () => initialCached?.data ?? []
  );
  const [loading, setLoading] = useState<boolean>(() => !initialCached);

  const fallbackProfileName = String(
    (profile as { full_name?: string; fullName?: string } | null)?.full_name ||
      (profile as { full_name?: string; fullName?: string } | null)?.fullName ||
      profile?.displayName ||
      user?.displayName ||
      profile?.username ||
      ''
  ).trim();

  const loadCertificates = useCallback(
    async (background = false) => {
      if (!user?.uid || isGuest) {
        setLoading(false);
        return;
      }
      if (!background) setLoading(true);
      try {
        const rows = await fetchMyCertificates();
        const myAttempts =
          rows.length > 0 ? await getMyTestAttempts().catch(() => []) : [];

        const enriched = rows.map((cert) => {
          let score = Math.max(0, Number(cert.scoreObtained ?? cert.score ?? 0));
          let totalQuestions = Math.max(
            0,
            Number(cert.totalMarks ?? cert.totalQuestions ?? 0)
          );
          let studentName = String(cert.studentName || '').trim();

          const matchingAttempts = Array.isArray(myAttempts)
            ? myAttempts.filter((a) => a.test_id === cert.grandLineId)
            : [];
          if (matchingAttempts.length > 0) {
            const best = [...matchingAttempts].sort(
              (a, b) => Number(b.score || 0) - Number(a.score || 0)
            )[0];
            if (best) {
              const attemptScore = Math.max(0, Number(best.score || 0));
              const attemptTotal = Math.max(
                0,
                Number(best.total_questions || totalQuestions || 0)
              );
              if (score === 0 && attemptScore > 0) score = attemptScore;
              if (attemptTotal > 0 && (totalQuestions === 0 || totalQuestions === 100)) {
                totalQuestions = attemptTotal;
              }
              if (
                (!studentName || studentName.toLowerCase() === 'student') &&
                best.user_name &&
                best.user_name.toLowerCase() !== 'student'
              ) {
                studentName = best.user_name;
              }
            }
          }

          if ((!studentName || studentName.toLowerCase() === 'student') && fallbackProfileName) {
            studentName = fallbackProfileName;
          }

          const percentage =
            totalQuestions > 0
              ? Math.max(0, Math.min(100, Math.round((score / totalQuestions) * 100)))
              : Math.max(0, Math.min(100, Math.round(Number(cert.percentage ?? 0))));

          return {
            ...cert,
            studentName: studentName || 'Student',
            score,
            scoreObtained: score,
            totalQuestions,
            totalMarks: totalQuestions,
            percentage,
          };
        });

        setCertificates(enriched);
        writeSwrCache(CERTIFICATES_CACHE_KEY, enriched, {
          freshTtlMs: 60_000,
          maxStaleMs: 15 * 60_000,
          persist: true,
        });
      } catch {
        // Keep cached or empty state silently
      } finally {
        setLoading(false);
      }
    },
    [user?.uid, isGuest, fallbackProfileName]
  );

  useEffect(() => {
    void loadCertificates(Boolean(initialCached));
  }, [loadCertificates, initialCached]);

  return (
    <section aria-label="My Certificates">
      <div className="db-sh">
        <h2>My Certificates</h2>
        <span>{certificates.length}</span>
      </div>

      {loading && certificates.length === 0 ? (
        <div className="db-cert-car" aria-label="Loading certificates">
          <div className="db-c db-cert" style={{ height: 320 }}>
            <div className="db-skel-bar" style={{ width: '58%', height: 22 }} />
            <div className="db-skel-bar" style={{ width: '75%', height: 18, marginTop: 12 }} />
            <div
              className="db-skel-bar"
              style={{ width: '100%', aspectRatio: '1.414 / 1', marginTop: 14, borderRadius: 18 }}
            />
          </div>
        </div>
      ) : certificates.length === 0 ? (
        <div className="db-empty">
          <b>No certificates yet</b>
          <p style={{ margin: 0 }}>
            Top performers in Grand Line mock exams receive verified certificates here.
          </p>
        </div>
      ) : (
        <div className="db-cert-car">
          {certificates.map((cert) => (
            <CertificateCarouselCard
              key={cert.id || cert.serial}
              cert={cert}
              onToast={onToast}
            />
          ))}
        </div>
      )}
    </section>
  );
});
