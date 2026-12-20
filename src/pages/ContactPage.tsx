import { useState, useEffect } from 'react';
import { Mail, MessageCircle, Phone, Send, CheckCircle2, AlertCircle, Clock, ArrowLeft } from 'lucide-react';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { PageMeta } from '@/components/ui/PageMeta';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useSmartBack } from '@/utils/homeUrl';

export function ContactPage() {
  const navigate = useNavigate();
  const { user, profileLoading } = useAuth();
  const { profile } = useUserProfile();
  const handleBack = useSmartBack();

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    message: '',
    website: '', // honeypot
  });

  // Prefill name and email from profile/user when available (user can still freely edit)
  useEffect(() => {
    if (user || profile) {
      setFormData((prev) => ({
        ...prev,
        name: prev.name ? prev.name : (profile?.displayName || user?.displayName || ''),
        email: prev.email ? prev.email : (profile?.email || user?.email || ''),
      }));
    }
  }, [user, profile]);

  // Contact page is public for logged-out visitors, guests, and signed-in students alike.

  const [formLoadedAt] = useState<number>(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [ticketSavedOnly, setTicketSavedOnly] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const validate = () => {
    const errors: Record<string, string> = {};
    const name = formData.name.trim();
    const email = formData.email.trim();
    const message = formData.message.trim();

    if (!name || name.length < 2) {
      errors.name = 'Please enter your name (at least 2 characters).';
    } else if (name.length > 80) {
      errors.name = 'Name cannot exceed 80 characters.';
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      errors.email = 'Please provide a valid email address.';
    }

    if (!message || message.length < 10) {
      errors.message = 'Message must be at least 10 characters long.';
    } else if (message.length > 2000) {
      errors.message = 'Message cannot exceed 2,000 characters.';
    }

    setFieldErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) document.getElementById('contact-' + first)?.focus();
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || ticketSavedOnly || submittedSuccess) return;
    setServerError(null);
    setSubmittedSuccess(false);
    setTicketSavedOnly(false);

    if (!validate()) return;

    setSubmitting(true);
    let firestoreTicketSaved = false;

    // Step 1: Save ticket to Firestore "supportTickets" collection first as guaranteed backup
    try {
      await addDoc(collection(db, 'supportTickets'), {
        name: formData.name.trim(),
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone.trim() || '',
        message: formData.message.trim(),
        status: 'open',
        pageOrigin: window.location.href,
        createdAt: serverTimestamp(),
      });
      firestoreTicketSaved = true;
    } catch (dbErr) {
      console.warn('[ContactPage] Could not save support ticket to Firestore:', dbErr);
    }

    // Step 2: Trigger server-side Resend email notification via /api/contact
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name.trim(),
          email: formData.email.trim().toLowerCase(),
          phone: formData.phone.trim(),
          message: formData.message.trim(),
          pageUrl: window.location.href,
          honeypot: formData.website,
          formLoadedAt,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (response.ok && data?.success) {
        setSubmittedSuccess(true);
        setFormData({ name: '', email: '', phone: '', message: '', website: '' });
      } else {
        if (firestoreTicketSaved) {
          // Ticket saved, but email notification failed
          setTicketSavedOnly(true);
        } else {
          setServerError(
            data?.error ||
              'We were unable to deliver your message. Please reach out via WhatsApp at 0305 8969050.'
          );
        }
      }
    } catch {
      if (firestoreTicketSaved) {
        setTicketSavedOnly(true);
      } else {
        setServerError(
          'Network connection error. You can also reach our team on WhatsApp at 0305 8969050.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageMeta
        title="Contact Student Support — Boardly"
        description="Get in touch with Boardly Technologies support team in Pakistan. Reach us via WhatsApp at 0305 8969050 or email at support@boardly.cfd."
        canonicalPath="/contact"
      />

      <div className="pt-4 sm:pt-6 pb-20 boardly-container page-enter space-y-8 sm:space-y-12">
        {/* In-app Back Navigation Link (visible when signed in) */}
        {user && (
          <div className="max-w-5xl mx-auto -mb-4 sm:-mb-6">
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors py-1.5 px-3 -ml-3 rounded-xl hover:bg-[var(--surface-muted)] cursor-pointer"
              aria-label="Back to previous page"
            >
              <ArrowLeft size={18} className="shrink-0" />
              <span>Back</span>
            </button>
          </div>
        )}

        {/* Header */}
        <div className="section-header max-w-3xl mx-auto text-center space-y-4">
          <div className="section-chip section-chip-red">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-pulse" />
            <span>Student Helpdesk</span>
          </div>
          <h1
            className="text-3xl sm:text-5xl font-extrabold text-[var(--text)] tracking-tight font-heading"
            style={{ fontFamily: 'var(--font-heading)', letterSpacing: '0.01em' }}
          >
            Contact Boardly Support
          </h1>
          <p className="text-base sm:text-lg text-[var(--muted)] leading-relaxed">
            Need assistance with your plan activation, Study Squad, or reporting a question formula error? Our support desk responds directly to every student.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start max-w-5xl mx-auto">
          {/* Contact Details Column */}
          <div className="lg:col-span-5 space-y-4 min-w-0 [overflow-wrap:anywhere]">
            {/* Phone & WhatsApp Card */}
            <div className="glass-card p-6 space-y-3 rounded-[24px]">
              <div className="w-10 h-10 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--accent-text)] flex items-center justify-center">
                <MessageCircle size={20} />
              </div>
              <div>
                <h3
                  className="text-base font-bold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}
                >
                  Phone &amp; WhatsApp Support
                </h3>
                <p className="text-xs text-[var(--muted)] mt-1">
                  Fastest response for urgent test session queries and payment confirmations.
                </p>
              </div>

              <div className="pt-2 space-y-2">
                <div className="text-base font-bold text-[var(--text)] font-heading">
                  0305 8969050
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href="https://wa.me/923058969050"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-full bg-[#047857] hover:bg-[#065f46] text-white transition-colors shadow-sm"
                  >
                    <span>Open WhatsApp</span>
                  </a>
                  <a
                    href="tel:+923058969050"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-full glass-pill text-[var(--text)] hover:border-[var(--accent-text)] transition-colors"
                  >
                    <Phone size={12} />
                    <span>Call Direct</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Email Card */}
            <div className="glass-card p-6 space-y-3 rounded-[24px]">
              <div className="w-10 h-10 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center">
                <Mail size={20} />
              </div>
              <div>
                <h3
                  className="text-base font-bold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}
                >
                  Official Support Email
                </h3>
                <p className="text-xs text-[var(--muted)] mt-1">
                  Direct inbox for institutional partnerships, campus captain applications, and data requests.
                </p>
              </div>

              <div className="pt-2">
                <a
                  href="mailto:support@boardly.cfd"
                  className="text-sm font-semibold text-[var(--accent-text)] hover:underline break-all"
                >
                  support@boardly.cfd
                </a>
              </div>
            </div>

            {/* Operating Hours Card */}
            <div className="glass-card p-6 space-y-3 rounded-[24px]">
              <div className="w-10 h-10 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--muted)] flex items-center justify-center">
                <Clock size={20} />
              </div>
              <div>
                <h3
                  className="text-base font-bold text-[var(--text)]"
                  style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}
                >
                  Desk Response Hours
                </h3>
                <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">
                  Monday &ndash; Saturday: 10:00 AM &ndash; 10:00 PM PKT (Asia/Karachi). Inquiries sent late at night are resolved the following morning.
                </p>
              </div>
            </div>
          </div>

          {/* Contact Form Column */}
          <div className="lg:col-span-7 min-w-0 order-first lg:order-none">
            <div className="glass-panel p-6 sm:p-8 space-y-6 rounded-[32px]">
              <div>
                <h2
                  className="text-xl font-bold text-[var(--text)] font-heading"
                  style={{ fontFamily: 'var(--font-heading)', letterSpacing: '0.01em' }}
                >
                  Send an Inquiry
                </h2>
                <p className="text-xs sm:text-sm text-[var(--muted)] mt-1">
                  Fill out the form below. We log every student ticket and reply within 24 hours.
                </p>
              </div>

              {submittedSuccess && (
                <div role="status" className="p-6 rounded-[24px] glass-row text-center space-y-2">
                  <CheckCircle2 size={32} className="text-[var(--success)] mx-auto" />
                  <h3 className="text-base font-bold text-[var(--text)]">Message Sent Successfully!</h3>
                  <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                    Thank you. We received your inquiry and our support team will reply to your email address shortly.
                  </p>
                  <button
                    onClick={() => setSubmittedSuccess(false)}
                    className="btn-secondary text-xs mt-3"
                    style={{ height: '40px' }}
                  >
                    Send Another Message
                  </button>
                </div>
              )}

              {ticketSavedOnly && (
                <div role="status" className="p-5 rounded-2xl glass-row space-y-2">
                  <div className="flex items-center gap-2 text-[var(--text)] font-semibold text-sm">
                    <CheckCircle2 size={18} className="text-success" />
                    <span>Support request saved</span>
                  </div>
                  <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                    We saved your inquiry but couldn&apos;t send the automated email notification. You can also reach us directly on WhatsApp at{' '}
                    <strong className="text-[var(--text)]">0305 8969050</strong> for assistance.
                  </p>
                  <div className="pt-2">
                    <a
                      href="https://wa.me/923058969050"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-full bg-[#047857] hover:bg-[#065f46] text-white"
                    >
                      Chat on WhatsApp (0305 8969050)
                    </a>
                  </div>
                </div>
              )}

              {serverError && (
                <div role="alert" className="p-4 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-xs text-[var(--danger)] flex items-start gap-2.5">
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-[var(--danger)]" />
                  <span>{serverError}</span>
                </div>
              )}

              {ticketSavedOnly && (
                <button type="button" className="btn-secondary min-h-11" onClick={() => {
                  setFormData(prev => ({ ...prev, message: '' }));
                  setTicketSavedOnly(false);
                }}>Start a new request</button>
              )}
              {!submittedSuccess && !ticketSavedOnly && (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {/* Honeypot field (hidden from real users) */}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor="contact-website">Website</label>
                    <input
                      id="contact-website"
                      type="text"
                      name="website"
                      value={formData.website}
                      onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                      tabIndex={-1}
                      autoComplete="off"
                    />
                  </div>

                  {/* Name field */}
                  <div>
                    <label
                      htmlFor="contact-name"
                      className="text-xs font-semibold text-[var(--text)] block mb-1.5"
                    >
                      Your Full Name <span className="text-danger">*</span>
                    </label>
                    <input
                      id="contact-name" aria-invalid={Boolean(fieldErrors.name)} aria-describedby={fieldErrors.name ? 'error-name' : undefined}
                      type="text"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="e.g. Ayesha Khan"
                      className={`w-full rounded-2xl px-4 py-3 bg-[var(--input-bg)] border text-base text-[var(--text)] placeholder-[var(--muted)] focus:ring-2 focus:ring-[var(--accent)] transition-colors ${
                        fieldErrors.name ? 'border-[var(--danger)]' : 'border-[var(--input-border)]'
                      }`}
                      style={{ height: '52px' }}
                    />
                    {fieldErrors.name && (
                      <p className="text-xs text-danger mt-1" id="error-name">{fieldErrors.name}</p>
                    )}
                  </div>

                  {/* Email & Phone fields in grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="contact-email"
                        className="text-xs font-semibold text-[var(--text)] block mb-1.5"
                      >
                        Email Address <span className="text-danger">*</span>
                      </label>
                      <input
                        id="contact-email" aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'error-email' : undefined}
                        type="email"
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        placeholder="student@example.com"
                        className={`w-full rounded-2xl px-4 py-3 bg-[var(--input-bg)] border text-base text-[var(--text)] placeholder-[var(--muted)] focus:ring-2 focus:ring-[var(--accent)] transition-colors ${
                          fieldErrors.email ? 'border-[var(--danger)]' : 'border-[var(--input-border)]'
                        }`}
                        style={{ height: '52px' }}
                      />
                      {fieldErrors.email && (
                        <p className="text-xs text-danger mt-1" id="error-email">{fieldErrors.email}</p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="contact-phone"
                        className="text-xs font-semibold text-[var(--text)] block mb-1.5"
                      >
                        Phone / WhatsApp (Optional)
                      </label>
                      <input
                        id="contact-phone"
                        type="tel"
                        value={formData.phone}
                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        placeholder="0300 1234567"
                        className="w-full rounded-2xl px-4 py-3 bg-[var(--input-bg)] border border-[var(--input-border)] text-base text-[var(--text)] placeholder-[var(--muted)] focus:ring-2 focus:ring-[var(--accent)] transition-colors"
                        style={{ height: '52px' }}
                      />
                    </div>
                  </div>

                  {/* Message field */}
                  <div>
                    <label
                      htmlFor="contact-message"
                      className="text-xs font-semibold text-[var(--text)] block mb-1.5"
                    >
                      Message / Question <span className="text-danger">*</span>
                    </label>
                    <textarea
                      id="contact-message" aria-invalid={Boolean(fieldErrors.message)} aria-describedby={fieldErrors.message ? 'error-message' : undefined}
                      rows={5}
                      value={formData.message}
                      onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                      placeholder="Describe your inquiry, payment slip reference, or technical question..."
                      maxLength={2000}
                      className={`w-full rounded-2xl p-4 bg-[var(--input-bg)] border text-base text-[var(--text)] placeholder-[var(--muted)] focus:ring-2 focus:ring-[var(--accent)] transition-colors ${
                        fieldErrors.message ? 'border-[var(--danger)]' : 'border-[var(--input-border)]'
                      }`}
                    />
                    <div className="flex justify-between items-center text-[11px] text-[var(--muted)] mt-1">
                      {fieldErrors.message ? (
                        <span className="text-danger" id="error-message">{fieldErrors.message}</span>
                      ) : (
                        <span>Minimum 10 characters</span>
                      )}
                      <span>{formData.message.length} / 2,000</span>
                    </div>
                  </div>

                  <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                    By submitting this inquiry, you agree to our{' '}
                    <Link to="/terms" className="underline hover:text-[var(--text)]">
                      Terms of Service
                    </Link>{' '}
                    and{' '}
                    <Link to="/privacy" className="underline hover:text-[var(--text)]">
                      Privacy Policy
                    </Link>
                    .
                  </p>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="relative overflow-hidden btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer shadow-lg"
                    style={{ height: '52px' }}
                  >
                    <Send size={16} />
                    <span>{submitting ? 'Sending...' : 'Send Inquiry'}</span>
                    {submitting && <ButtonLineLoader />}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Helpful Support Topics Guide (300+ original words for students & transparency) */}
        <section className="max-w-5xl mx-auto glass-panel p-6 sm:p-8 rounded-[28px] space-y-6">
          <div className="space-y-2">
            <h2 className="font-heading text-xl sm:text-2xl font-bold text-[var(--text)]">
              How Our Student Helpdesk Can Assist You
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Every message sent through this form or emailed directly to{' '}
              <a href="mailto:support@boardly.cfd" className="text-[var(--accent-text)] font-semibold hover:underline">
                support@boardly.cfd
              </a>{' '}
              is reviewed by the Boardly Technologies &amp; SHS Virtual Academy support team in Pakistan. Including your registered email address, relevant subject or chapter name, or transaction reference helps us resolve your request on the very first reply.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="glass-card p-5 rounded-2xl space-y-1.5">
              <h3 className="text-sm font-bold text-[var(--text)]">
                Account Access &amp; Local Plan Activation
              </h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Need help signing in, updating your exam track, or verifying a JazzCash, Opay, SadaPay, NayaPay, or bank transfer receipt? Share your account email and payment slip reference so our billing desk can verify and activate your subscription promptly.
              </p>
            </div>

            <div className="glass-card p-5 rounded-2xl space-y-1.5">
              <h3 className="text-sm font-bold text-[var(--text)]">
                MCQ, Answer Key &amp; Formula Corrections
              </h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Accuracy matters for high-stakes exams like PMDC MDCAT, NUST NET, UET ECAT, FAST, and HSSC board papers. If you spot a typo, formatting issue, or textbook discrepancy in any MCQ or formula sheet, send us the chapter link and question details for review.
              </p>
            </div>

            <div className="glass-card p-5 rounded-2xl space-y-1.5">
              <h3 className="text-sm font-bold text-[var(--text)]">
                Boardly Examiners &amp; Institutional Partnerships
              </h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Educators, academies, and verified top-performing students interested in authoring Boardly Arena mock exams or collaborating with SHS Virtual Academy can email{' '}
                <a href="mailto:support@boardly.cfd" className="underline text-[var(--text)]">
                  support@boardly.cfd
                </a>{' '}
                with their teaching background and subject specialization.
              </p>
            </div>

            <div className="glass-card p-5 rounded-2xl space-y-1.5">
              <h3 className="text-sm font-bold text-[var(--text)]">
                Content Removal, Copyright &amp; Privacy Requests
              </h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                To report inappropriate posts in Boardly Commons, submit a copyright/DMCA takedown notice, or request account deletion under our Privacy Policy, write to{' '}
                <a href="mailto:support@boardly.cfd" className="underline text-[var(--text)]">
                  support@boardly.cfd
                </a>{' '}
                with the exact URL. You can also browse our{' '}
                <Link to="/faq" className="underline text-[var(--text)]">
                  FAQ
                </Link>{' '}
                or{' '}
                <Link to="/about" className="underline text-[var(--text)]">
                  About Boardly
                </Link>{' '}
                pages for quick answers.
              </p>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

export default ContactPage;
