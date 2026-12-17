import React from "react";
import { Link } from "react-router-dom";
import { ChevronDown, HelpCircle, ArrowRight } from "lucide-react";
import { PageMeta } from "@/components/ui/PageMeta";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { buildPlansCatalog, getAnnualSavingsBadgeLabel } from "@/config/plans";
import { DEFAULT_PLANS_CONFIG } from "@/lib/planTier";

const faqCatalog = buildPlansCatalog(DEFAULT_PLANS_CONFIG);
const faqSavingsBadge = getAnnualSavingsBadgeLabel(
  DEFAULT_PLANS_CONFIG.annualDiscountPercent,
);

const FAQ_ITEMS = [
  {
    q: "What are Boardly’s plans and how much do they cost?",
    a: `Boardly offers four plans in order from starter to highest capacity: Free (PKR 0), Plus (PKR ${faqCatalog.pro_monthly.price_pkr.toLocaleString()}/month or PKR ${faqCatalog.pro_annual.price_pkr.toLocaleString()}/year), Pro (PKR ${faqCatalog.plus_monthly.price_pkr.toLocaleString()}/month or PKR ${faqCatalog.plus_annual.price_pkr.toLocaleString()}/year), and Max (PKR ${faqCatalog.max_monthly.price_pkr.toLocaleString()}/month or PKR ${faqCatalog.max_annual.price_pkr.toLocaleString()}/year). Choosing yearly billing saves 2 months (${faqSavingsBadge}) compared to paying monthly.`,
  },
  {
    q: "Can I practice with timed conditions and negative marking?",
    a: "Yes. Boardly offers untimed chapter practice and timed mock tests. For mocks with a configurable penalty, leave it off when simulating PMDC MDCAT or NUST NET, as neither official exam deducts marks for incorrect answers. For other exams, follow the testing authority’s current rules.",
  },
  {
    q: "When do daily practice limits and study streaks refresh?",
    a: "Daily practice counters, free attempt quotas, and daily study streaks reset automatically every night at 12:00 AM Pakistan Standard Time (PKT, Asia/Karachi, UTC+5). This ensures your daily targets always align with Pakistan’s study schedule rather than foreign server timezones.",
  },
  {
    q: "Which Pakistani boards, subjects, and university entry tests are covered?",
    a: "Boardly covers Class 11 (HSSC-I) and Class 12 (HSSC-II) Physics, Chemistry, Biology, Mathematics, Computer Science, and English across FBISE, Punjab (BISE Lahore, Rawalpindi, Multan, Faisalabad, Gujranwala), Sindh, KPK, and Balochistan curricula, alongside dedicated tracks for PMDC MDCAT, NUMS, NUST NET, UET ECAT, FAST-NUCES, and GIKI.",
  },
  {
    q: "Do I need an account to browse study material and syllabus chapters?",
    a: "No. Visitors can freely explore our public Subject MCQs directory, chapter syllabi, Formula Vault, Study Material Library, and Boardly Commons discussions without creating an account. Signing in for free unlocks saved attempt history, personalized weak-topic analytics, posting in Commons, and full timed mock sessions. Free members can read notes online. PDF downloads require Plus, Pro, or Max.",
  },
  {
    q: "What is Boardly Commons and how does peer note sharing work?",
    a: "Boardly Commons is our open student academic community where students and educators share handwritten notes, solved past papers, concise formula sheets, and conceptual doubts. Every public post can be read by visitors, while signed-in students can upload study resources, upvote helpful guides, comment with step-by-step solutions, and report inaccurate material for moderator review.",
  },
  {
    q: "What are Boardly Arena public mocks and who are Boardly Examiners?",
    a: "Boardly Examiners are verified student mentors, subject specialists, and educators approved by our academic team to author and publish structured mock exams on Boardly Arena. Students can inspect test syllabi and live standings publicly, and sign in to take full timed exams and compare their performance nationwide.",
  },
  {
    q: "How do I pay for a paid plan if I do not have an international credit card?",
    a: "Boardly is built for Pakistani students and supports 100% local payment methods including JazzCash, Opay, SadaPay, NayaPay, and direct local bank transfer. After submitting your payment slip reference, our support team verifies the transaction quickly so you can continue preparing without needing a Visa or Mastercard.",
  },
  {
    q: "Can I study effectively on a smartphone or low-bandwidth connection?",
    a: "Yes. Every test runner, mathematical equation rendered with KaTeX, Commons post, and Study Material page is designed to load quickly and stay legible on standard Android phones, iPhones, tablets, and desktop laptops without heavy downloads.",
  },
  {
    q: "How do I report a wrong MCQ answer key or broken study material link?",
    a: "If you notice a typographical error, textbook mismatch, or broken PDF attachment anywhere on Boardly, you can use the in-page Report button or email the page URL and correction details directly to support@boardly.cfd. Our academic quality team reviews every report against standard HSSC textbooks.",
  },
  {
    q: "Is Boardly affiliated with PMDC, NUST, UET, FAST, or any official board?",
    a: "No. Boardly is an independent educational preparation platform built and operated by SHS Virtual Academy and Boardly Technologies. Official registration dates, roll number slips, and merit lists are published solely by the respective universities and Boards of Intermediate and Secondary Education.",
  },
];

export const FaqPage: React.FC = () => {
  const [closed, setClosed] = React.useState<Record<number, boolean>>({});
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_ITEMS.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.a,
      },
    })),
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pt-28 pb-24 px-4 sm:px-6">
      <PageMeta
        title="Frequently Asked Questions (FAQ) — Boardly"
        description="Answers to common questions about Boardly's Class 11 & 12 MCQ bank, timed entrance exam mocks, Boardly Commons, Boardly Examiners, PKT midnight resets, and local Pakistani payments."
        canonicalPath="/faq"
        jsonLd={faqSchema}
      />

      <div className="max-w-4xl mx-auto">
        <Breadcrumbs items={[{ label: "FAQ" }]} />

        <div className="glass-panel p-8 sm:p-10 mb-8">
          <div className="section-chip-red mb-4">
            <HelpCircle size={13} />
            <span>Student Help Center</span>
          </div>
          <h1 className="font-heading text-3xl sm:text-4xl font-bold text-[var(--text)] mb-3">
            Frequently Asked Questions
          </h1>
          <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
            Everything you need to know about practicing subject MCQs on
            Boardly, browsing study notes in Commons, taking timed Boardly Arena
            mocks published by Boardly Examiners, and upgrading with local
            Pakistani payment methods.
          </p>
        </div>

        <div className="space-y-3 mb-10">
          {FAQ_ITEMS.map((item, idx) => (
            <div
              key={idx}
              className="glass-card overflow-hidden group bm-question"
            >
              <button
                type="button"
                aria-expanded={!closed[idx]}
                aria-controls={`answer-${idx}`}
                onClick={() =>
                  setClosed((prev) => ({ ...prev, [idx]: !prev[idx] }))
                }
                className="w-full flex items-center justify-between gap-4 p-5 sm:p-6 text-left cursor-pointer list-none"
              >
                <span className="font-semibold text-sm sm:text-base text-[var(--text)]">
                  {item.q}
                </span>
                <ChevronDown
                  size={18}
                  className="text-[var(--muted)] shrink-0 transition-transform duration-200 "
                />
              </button>
              <div
                className="bm-answer"
                aria-hidden={!!closed[idx]}
                id={`answer-${idx}`}
              >
                <div className="overflow-hidden">
                  <div className="px-5 sm:px-6 pb-6 pt-0 text-sm text-[var(--text-secondary)] leading-relaxed border-t border-[var(--border)]">
                    <p className="pt-4">{item.a}</p>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="glass-panel p-7 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h2 className="font-heading text-xl font-bold text-[var(--text)] mb-1">
              Still have a question?
            </h2>
            <p className="text-xs sm:text-sm text-[var(--muted)]">
              Email our student helpdesk at{" "}
              <a
                href="mailto:support@boardly.cfd"
                className="text-[var(--accent-text)] font-semibold hover:underline"
              >
                support@boardly.cfd
              </a>{" "}
              or send a ticket for accounts, syllabus coverage, or local
              billing.
            </p>
          </div>
          <Link
            to="/contact"
            className="btn-primary px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-2 shrink-0"
          >
            <span>Contact Support</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </div>
  );
};

export default FaqPage;
