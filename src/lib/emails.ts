/**
 * Boardly Unified Email Templates (`/src/lib/emails.ts`)
 * ============================================================================
 * Single source of truth for every outbound email Boardly sends.
 *
 * Strict constraints followed on every template:
 * - 100% table-based layout with inline CSS only (zero flexbox, grid, <style>,
 *   external CSS, scripts, or remote images) for Gmail, Outlook, and mobile mail.
 * - Hidden preheader line included in every template.
 * - All user-supplied values are HTML-escaped via `escapeEmailHtml`, and all URLs
 *   are validated via `sanitizeEmailUrl` (http/https/mailto/relative only).
 * - Every function returns `{ subject, preheader, html, text }`.
 * - Zero hardcoded plan limits or prices: all values come directly from `BOARDLY_PLANS`
 *   and `DEFAULT_PLANS_CONFIG` (`src/config/plans.ts` / `src/lib/planTier.ts`).
 */

import {
  BOARDLY_PLANS,
  DEFAULT_PLANS_CONFIG,
  normalizePlansConfig,
  type PaidPlanTier,
  type PlansConfigDoc,
} from './planTier';
import {
  PAYMENT_METHODS_PAIR_LABEL,
  formatPaymentMethodLabel,
} from '../constants/branding';

export interface BoardlyEmailOutput {
  subject: string;
  preheader: string;
  html: string;
  text: string;
}

const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO_STACK =
  "ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono','Courier New',monospace";
const SUPPORT_EMAIL = 'support@boardly.cfd';
const DEFAULT_APP_URL = 'https://boardly.cfd';

export function escapeEmailHtml(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeEmailMultiline(value: unknown): string {
  return escapeEmailHtml(value).replace(/\r\n|\r|\n/g, '<br />');
}

export function sanitizeHeaderText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

export function sanitizeEmailUrl(rawUrl: unknown, fallback = DEFAULT_APP_URL): string {
  const str = String(rawUrl ?? '').trim();
  if (!str) return fallback;
  // Allow Firebase console placeholders such as %LINK%
  if (str === '%LINK%') return str;
  if (/^(https?:|mailto:)/i.test(str)) {
    return str;
  }
  if (str.startsWith('/')) {
    return `${DEFAULT_APP_URL}${str}`;
  }
  return fallback;
}

function normalizeAppUrl(appUrl?: string): string {
  const clean = sanitizeEmailUrl(appUrl || DEFAULT_APP_URL, DEFAULT_APP_URL);
  return clean.replace(/\/+$/, '');
}

function firstNameOf(name?: string, fallback = 'there'): string {
  const clean = String(name || '').trim();
  if (!clean) return fallback;
  return clean.split(/\s+/)[0] || fallback;
}

export function formatEmailPktDate(dateInput?: Date | string | number): string {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    const safe = Number.isNaN(d.getTime()) ? new Date() : d;
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(safe);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function formatEmailPktDateTime(dateInput?: Date | string | number): string {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    const safe = Number.isNaN(d.getTime()) ? new Date() : d;
    const datePart = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(safe);
    const timePart = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Karachi',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(safe);
    return `${datePart}, ${timePart} PKT`;
  } catch {
    return new Date().toISOString();
  }
}

export interface PlanEmailStyle {
  tier: PaidPlanTier;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  symbol: string;
  gradientStart: string;
  gradientEnd: string;
  accent: string;
  textTint: string;
  borderTint: string;
  softBg: string;
  testsPerDay: number;
  aiCreditsPerMonth: number;
  pdfsPerHour: number;
  commonsPostsPerDay: number;
  chatMessagesPerDay: number;
  historyLabel: string;
  savedQuestionsLimit: number;
  downloadableFormulaSheets: boolean;
  studyPlanLabel: string | null;
  supportLabel: string;
  monthlyPricePkr: number;
  annualPricePkr: number;
  includedHighlights: string[];
}

/**
 * Resolves a paid plan tier ('pro' | 'plus' | 'max') from one or more candidate fields
 * (e.g., planTier, planId, plan, tier, planName, packageName) in priority order.
 * Recognizes canonical IDs ('max_annual'), display names ('Boardly Max'), and short names ('max').
 */
export function resolvePaidPlanTier(...candidates: unknown[]): PaidPlanTier {
  for (const candidate of candidates) {
    const raw = String(candidate ?? '').trim().toLowerCase();
    if (!raw) continue;
    if (
      raw === 'max' ||
      raw.startsWith('max_') ||
      raw.startsWith('max ') ||
      raw === 'boardly_max' ||
      /\bmax\b/.test(raw)
    ) {
      return 'max';
    }
    if (
      raw === 'plus' ||
      raw.startsWith('plus_') ||
      raw.startsWith('plus ') ||
      raw === 'boardly_plus' ||
      /\bplus\b/.test(raw)
    ) {
      return 'plus';
    }
    if (
      raw === 'pro' ||
      raw.startsWith('pro_') ||
      raw.startsWith('pro ') ||
      raw === 'boardly_pro' ||
      /\bpro\b/.test(raw) ||
      raw === 'premium'
    ) {
      return 'pro';
    }
  }
  return 'pro';
}

/**
 * Resolves billing cycle ('monthly' | 'annual' | 'custom') from explicit cycle, planId, planName, or durationDays.
 */
export function resolvePlanBillingCycle(params: {
  billingCycle?: unknown;
  planId?: unknown;
  planName?: unknown;
  durationDays?: unknown;
}): 'monthly' | 'annual' | 'custom' {
  const explicit = String(params.billingCycle ?? '').trim().toLowerCase();
  if (explicit === 'custom') return 'custom';
  if (explicit === 'annual' || explicit === 'yearly' || explicit === 'year') return 'annual';
  if (explicit === 'monthly' || explicit === 'month') return 'monthly';

  const planIdRaw = String(params.planId ?? '').trim().toLowerCase();
  if (planIdRaw.includes('annual') || planIdRaw.includes('year')) return 'annual';
  if (planIdRaw.includes('custom')) return 'custom';
  if (planIdRaw.includes('month')) return 'monthly';

  const planNameRaw = String(params.planName ?? '').trim().toLowerCase();
  if (planNameRaw.includes('annual') || planNameRaw.includes('year')) return 'annual';

  const days = Number(params.durationDays);
  if (Number.isFinite(days) && days >= 300) return 'annual';
  return 'monthly';
}

function buildDynamicPlanEmailHighlights(
  tier: PaidPlanTier,
  aiCreditsPerMonth: number
): string[] {
  const limits = BOARDLY_PLANS[tier].limits;
  const items: string[] = [
    `${limits.testsPerDay.toLocaleString()} timed tests a day across every chapter`,
    `${aiCreditsPerMonth.toLocaleString()} AI credits a month (${limits.aiThinkingDepth})`,
    `${limits.pdfDownloadsPerHour.toLocaleString()} PDF download${limits.pdfDownloadsPerHour === 1 ? '' : 's'} an hour`,
    `${limits.commonsPostsPerDay.toLocaleString()} posts and ${limits.chatMessagesPerDay.toLocaleString()} chat messages a day`,
    `${limits.historyLabel} of test history${limits.adFree ? ' · Ad-free experience' : ''}`,
  ];
  if (limits.studyPlanLabel) {
    items.push(limits.studyPlanLabel);
  }
  if (limits.savedQuestionsLimit > 0) {
    items.push(
      `Mistake review (${limits.savedQuestionsLimit.toLocaleString()} saved questions)${limits.downloadableFormulaSheets ? ' & downloadable formula sheets' : ''}`
    );
  }
  items.push(limits.supportLabel);
  return items;
}

export function getPlanEmailStyle(
  plan: PaidPlanTier | string,
  rawPlansConfig?: Partial<PlansConfigDoc> | null
): PlanEmailStyle {
  const tier = resolvePaidPlanTier(plan);
  const cfg = normalizePlansConfig((rawPlansConfig as Record<string, any>) || DEFAULT_PLANS_CONFIG);
  const spec = BOARDLY_PLANS[tier];
  const tierCfg = cfg[tier];
  const aiCreditsPerMonth = tierCfg.aiCreditsPerMonth;
  const includedHighlights = buildDynamicPlanEmailHighlights(tier, aiCreditsPerMonth);

  const sharedLimits = {
    tier,
    name: spec.name,
    shortName: spec.shortName,
    tagline: spec.tagline,
    description: spec.description,
    testsPerDay: spec.limits.testsPerDay,
    aiCreditsPerMonth,
    pdfsPerHour: spec.limits.pdfDownloadsPerHour,
    commonsPostsPerDay: spec.limits.commonsPostsPerDay,
    chatMessagesPerDay: spec.limits.chatMessagesPerDay,
    historyLabel: spec.limits.historyLabel,
    savedQuestionsLimit: spec.limits.savedQuestionsLimit,
    downloadableFormulaSheets: spec.limits.downloadableFormulaSheets,
    studyPlanLabel: spec.limits.studyPlanLabel,
    supportLabel: spec.limits.supportLabel,
    monthlyPricePkr: tierCfg.pricePkrMonthly,
    annualPricePkr: tierCfg.pricePkrAnnual,
    includedHighlights,
  };

  if (tier === 'max') {
    return {
      ...sharedLimits,
      symbol: '★',
      gradientStart: '#8b85ff',
      gradientEnd: '#4f46e5',
      accent: '#4f46e5',
      textTint: '#4338ca',
      borderTint: '#c7d2fe',
      softBg: '#eef2ff',
    };
  }

  if (tier === 'plus') {
    return {
      ...sharedLimits,
      symbol: '▲▲',
      gradientStart: '#ff8fc3',
      gradientEnd: '#c026d3',
      accent: '#c026d3',
      textTint: '#a61c63',
      borderTint: '#f5d0fe',
      softBg: '#fdf4ff',
    };
  }

  return {
    ...sharedLimits,
    symbol: '▲',
    gradientStart: '#4af0bd',
    gradientEnd: '#0a9a8e',
    accent: '#0a9a8e',
    textTint: '#066e6a',
    borderTint: '#99f6e4',
    softBg: '#f0fdfa',
  };
}

export function getFreeLimitsSummary(rawPlansConfig?: Partial<PlansConfigDoc> | null): {
  testsPerDay: number;
  aiCreditsPerMonth: number;
  pdfsPerHour: number;
  summarySentence: string;
} {
  const cfg = normalizePlansConfig((rawPlansConfig as Record<string, any>) || DEFAULT_PLANS_CONFIG);
  const freeSpec = BOARDLY_PLANS.free;
  const testsPerDay = freeSpec.limits.testsPerDay;
  const aiCreditsPerMonth = cfg.free.aiCreditsPerMonth;
  const pdfsPerHour = freeSpec.limits.pdfDownloadsPerHour;
  const pdfPhrase =
    pdfsPerHour <= 0
      ? 'no PDF downloads'
      : `${pdfsPerHour.toLocaleString()} PDF download${pdfsPerHour === 1 ? '' : 's'} an hour`;
  return {
    testsPerDay,
    aiCreditsPerMonth,
    pdfsPerHour,
    summarySentence: `${testsPerDay.toLocaleString()} tests a day, ${aiCreditsPerMonth.toLocaleString()} AI credits a month and ${pdfPhrase}`,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// SHARED TABLE-BASED LAYOUT BUILDING BLOCKS (Inline CSS only, zero remote imgs)
// ─────────────────────────────────────────────────────────────────────────────

interface CardFrameOptions {
  preheader: string;
  headerBgFallback: string;
  headerGradient: string;
  pillText: string;
  pillColor: string;
  iconSymbol: string;
  iconColor?: string;
  heading: string;
  subtitle: string;
  bodyHtml: string;
  recipientEmail?: string;
  marketing?: boolean;
  adminFooterOnly?: boolean;
  appUrl?: string;
}

function renderCardFrame(opts: CardFrameOptions): string {
  const appUrl = normalizeAppUrl(opts.appUrl);
  const prefsUrl = `${appUrl}/dashboard/settings?section=notifications`;
  const safePreheader = escapeEmailHtml(opts.preheader);
  const safePill = escapeEmailHtml(opts.pillText);
  const safeHeading = escapeEmailHtml(opts.heading);
  const safeSubtitle = escapeEmailHtml(opts.subtitle);
  const safeRecipient = opts.recipientEmail ? escapeEmailHtml(opts.recipientEmail) : '';

  const footerHtml = opts.adminFooterOnly
    ? `
      <p style="margin:0;font-family:${FONT_STACK};font-size:12px;line-height:1.6;color:#64748b;">
        <strong style="color:#0f172a;">Boardly</strong> &middot; Pakistan's Exam Prep Community<br />
        Reply directly to this email to reach the student.
      </p>`
    : `
      <p style="margin:0;font-family:${FONT_STACK};font-size:12px;line-height:1.65;color:#64748b;">
        <strong style="color:#0f172a;">Boardly</strong> &middot; Pakistan's Exam Prep Community<br />
        Questions? Write to <a href="mailto:${SUPPORT_EMAIL}" style="color:#2563eb;text-decoration:none;font-weight:600;">${SUPPORT_EMAIL}</a>${
          safeRecipient ? `<br />Sent to ${safeRecipient}` : ''
        }${
          opts.marketing
            ? `<br /><a href="${escapeEmailHtml(prefsUrl)}" style="color:#64748b;text-decoration:underline;">Manage email preferences</a>`
            : ''
        }
      </p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1.0" />
<meta name="x-apple-disable-message-reformatting" />
<title>${safeHeading}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;font-size:1px;color:#f1f5f9;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">${safePreheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f5f9" style="background-color:#f1f5f9;width:100%;border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:560px;width:100%;background-color:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;border-collapse:separate;">
          <!-- Header Banner -->
          <tr>
            <td bgcolor="${opts.headerBgFallback}" style="background-color:${opts.headerBgFallback};background-image:${opts.headerGradient};padding:24px 28px 28px 28px;border-radius:16px 16px 0 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                      <tr>
                        <td width="28" height="28" align="center" valign="middle" bgcolor="#ffffff" style="width:28px;height:28px;background-color:#ffffff;border-radius:7px;font-family:${FONT_STACK};font-size:15px;font-weight:800;color:${opts.pillColor};line-height:28px;">
                          B
                        </td>
                        <td style="padding-left:9px;font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">
                          Boardly
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;background-color:#ffffff;color:${opts.pillColor};font-family:${FONT_STACK};font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;padding:5px 11px;border-radius:999px;line-height:1;">
                      ${safePill}
                    </span>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:20px;">
                <tr>
                  <td>
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                      <tr>
                        <td width="44" height="44" align="center" valign="middle" bgcolor="#ffffff" style="width:44px;height:44px;background-color:#ffffff;border-radius:22px;font-family:${FONT_STACK};font-size:20px;line-height:44px;color:${opts.iconColor || opts.pillColor};font-weight:800;">
                          ${opts.iconSymbol}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:14px;font-family:${FONT_STACK};font-size:24px;font-weight:800;line-height:1.25;color:#ffffff;letter-spacing:-0.02em;">
                    ${safeHeading}
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:6px;font-family:${FONT_STACK};font-size:14px;font-weight:400;line-height:1.5;color:#f8fafc;">
                    ${safeSubtitle}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:26px 28px 22px 28px;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
              ${opts.bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:0 28px 24px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-top:1px solid #e2e8f0;">
                <tr>
                  <td style="padding-top:18px;">
                    ${footerHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderPillButton(label: string, url: string, bgColor: string, textColor = '#ffffff'): string {
  const safeHref = escapeEmailHtml(sanitizeEmailUrl(url));
  const safeLabel = escapeEmailHtml(label);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
    <tr>
      <td align="center" bgcolor="${bgColor}" style="background-color:${bgColor};border-radius:999px;">
        <a href="${safeHref}" target="_blank" style="display:inline-block;padding:12px 24px;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:${textColor};text-decoration:none;border-radius:999px;line-height:1.2;">
          ${safeLabel}
        </a>
      </td>
    </tr>
  </table>`;
}

interface InfoTileItem {
  label: string;
  valueHtml: string;
}

function renderInfoTileGrid(tiles: InfoTileItem[]): string {
  const rows: string[] = [];
  for (let i = 0; i < tiles.length; i += 2) {
    const left = tiles[i];
    const right = tiles[i + 1];
    rows.push(`
      <tr>
        <td width="50%" valign="top" style="padding:${i > 0 ? '10px ' : '0 '}5px 0 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background-color:#f8fafc;border-radius:10px;border-collapse:separate;">
            <tr>
              <td style="padding:12px 14px;">
                <div style="font-family:${FONT_STACK};font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;line-height:1.3;">${escapeEmailHtml(left.label)}</div>
                <div style="margin-top:4px;font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#0f172a;line-height:1.4;word-break:break-word;">${left.valueHtml}</div>
              </td>
            </tr>
          </table>
        </td>
        ${
          right
            ? `<td width="50%" valign="top" style="padding:${i > 0 ? '10px ' : '0 '}0 0 5px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background-color:#f8fafc;border-radius:10px;border-collapse:separate;">
                  <tr>
                    <td style="padding:12px 14px;">
                      <div style="font-family:${FONT_STACK};font-size:10px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;line-height:1.3;">${escapeEmailHtml(right.label)}</div>
                      <div style="margin-top:4px;font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#0f172a;line-height:1.4;word-break:break-word;">${right.valueHtml}</div>
                    </td>
                  </tr>
                </table>
              </td>`
            : `<td width="50%" valign="top" style="padding:${i > 0 ? '10px ' : '0 '}0 0 5px;">&nbsp;</td>`
        }
      </tr>
    `);
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rows.join('')}</table>`;
}

function renderAlertBox(params: {
  label: string;
  bodyHtml: string;
  bgColor: string;
  labelColor: string;
  textColor?: string;
}): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${params.bgColor}" style="background-color:${params.bgColor};border-radius:10px;border-collapse:separate;">
    <tr>
      <td style="padding:14px 16px;">
        <div style="font-family:${FONT_STACK};font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:${params.labelColor};line-height:1.3;">${escapeEmailHtml(params.label)}</div>
        <div style="margin-top:5px;font-family:${FONT_STACK};font-size:13px;line-height:1.55;color:${params.textColor || '#1e293b'};word-break:break-word;">${params.bodyHtml}</div>
      </td>
    </tr>
  </table>`;
}

function renderChecklistRows(items: string[], circleBg: string, checkColor: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
    ${items
      .map(
        (item) => `
      <tr>
        <td width="26" valign="top" style="padding:5px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            <tr>
              <td width="18" height="18" align="center" valign="middle" bgcolor="${circleBg}" style="width:18px;height:18px;background-color:${circleBg};border-radius:9px;font-family:${FONT_STACK};font-size:11px;font-weight:800;color:${checkColor};line-height:18px;">
                &#10003;
              </td>
            </tr>
          </table>
        </td>
        <td valign="top" style="padding:4px 0 4px 4px;font-family:${FONT_STACK};font-size:14px;line-height:1.5;color:#1e293b;">
          ${escapeEmailHtml(item)}
        </td>
      </tr>`
      )
      .join('')}
  </table>`;
}

function renderPlanMetricsBox(style: PlanEmailStyle, billingLabel: string): string {
  const safeBilling = escapeEmailHtml(billingLabel);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;border:1.5px solid ${style.borderTint};border-radius:14px;border-collapse:separate;">
    <tr>
      <td style="padding:18px 18px 14px 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
          <tr>
            <td width="40" valign="middle">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                <tr>
                  <td width="34" height="34" align="center" valign="middle" bgcolor="${style.accent}" style="width:34px;height:34px;background-color:${style.accent};background-image:linear-gradient(135deg,${style.gradientStart} 0%,${style.gradientEnd} 100%);border-radius:17px;font-family:${FONT_STACK};font-size:13px;font-weight:800;color:#ffffff;line-height:34px;">
                    ${escapeEmailHtml(style.symbol)}
                  </td>
                </tr>
              </table>
            </td>
            <td valign="middle" style="padding-left:6px;">
              <div style="font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#0f172a;line-height:1.25;">${escapeEmailHtml(style.name)}</div>
              <div style="font-family:${FONT_STACK};font-size:12px;color:#64748b;line-height:1.35;">${safeBilling}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:6px 14px 18px 14px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
          <tr>
            <td width="33%" align="center" valign="top" style="padding:4px;">
              <div style="font-family:${FONT_STACK};font-size:20px;font-weight:800;color:#0f172a;line-height:1.2;">${style.testsPerDay.toLocaleString()}</div>
              <div style="margin-top:3px;font-family:${FONT_STACK};font-size:11px;color:#64748b;line-height:1.3;">tests a day</div>
            </td>
            <td width="34%" align="center" valign="top" style="padding:4px;">
              <div style="font-family:${FONT_STACK};font-size:20px;font-weight:800;color:#0f172a;line-height:1.2;">${style.aiCreditsPerMonth.toLocaleString()}</div>
              <div style="margin-top:3px;font-family:${FONT_STACK};font-size:11px;color:#64748b;line-height:1.3;">AI credits a month</div>
            </td>
            <td width="33%" align="center" valign="top" style="padding:4px;">
              <div style="font-family:${FONT_STACK};font-size:20px;font-weight:800;color:#0f172a;line-height:1.2;">${style.pdfsPerHour.toLocaleString()}</div>
              <div style="margin-top:3px;font-family:${FONT_STACK};font-size:11px;color:#64748b;line-height:1.3;">PDFs an hour</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. 01_verify_email
// ─────────────────────────────────────────────────────────────────────────────

export function email01VerifyEmail(params: {
  code?: string;
  verifyUrl?: string;
  studentEmail?: string;
  expiresMinutes?: number;
  appUrl?: string;
}): BoardlyEmailOutput {
  const expiresMinutes = params.expiresMinutes ?? 10;
  const rawCode = String(params.code || '').replace(/\s+/g, '');
  const formattedCode =
    rawCode.length === 6
      ? `${rawCode.slice(0, 3).split('').join(' ')}&nbsp;&nbsp;&nbsp;${rawCode.slice(3).split('').join(' ')}`
      : escapeEmailHtml(rawCode || '------');

  const subject = rawCode
    ? `${rawCode} is your Boardly verification code`
    : 'Verify your email for Boardly';
  const preheader = rawCode
    ? `Enter ${rawCode} to verify your Boardly account. Expires in ${expiresMinutes} minutes.`
    : 'Verify your email address to finish creating your Boardly account.';

  const codeBoxHtml = rawCode
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background-color:#f8fafc;border:1.5px dashed #cbd5e1;border-radius:12px;border-collapse:separate;">
        <tr>
          <td align="center" style="padding:22px 16px;font-family:${MONO_STACK};font-size:30px;font-weight:800;letter-spacing:0.1em;color:#0f172a;line-height:1.2;">
            ${formattedCode}
          </td>
        </tr>
      </table>`
    : '';

  const buttonHtml = params.verifyUrl
    ? `<div style="margin-top:${rawCode ? '18px' : '0'};">${renderPillButton('Verify email', params.verifyUrl, '#1e2547')}</div>`
    : '';

  const bodyHtml = `
    ${codeBoxHtml}
    ${buttonHtml}
    <p style="margin:18px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.6;color:#64748b;">
      ${
        rawCode
          ? `This code expires in ${expiresMinutes} minutes.`
          : 'This verification link works once.'
      } If you did not create a Boardly account, you can ignore this email.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'ACCOUNT',
    pillColor: '#1e2547',
    iconSymbol: '&#128272;',
    heading: 'Verify your email',
    subtitle: rawCode
      ? 'Enter this code to finish creating your account.'
      : 'Tap the button below to finish creating your account.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl: params.appUrl,
  });

  const text = [
    'Verify your email — Boardly',
    '',
    rawCode
      ? `Your verification code is: ${rawCode}`
      : 'Use the link below to verify your email address.',
    ...(params.verifyUrl ? [`Verification link: ${sanitizeEmailUrl(params.verifyUrl)}`] : []),
    '',
    rawCode
      ? `This code expires in ${expiresMinutes} minutes. If you did not create a Boardly account, you can ignore this email.`
      : 'If you did not create a Boardly account, you can ignore this email.',
    '',
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. 02_welcome (Marketing style)
// ─────────────────────────────────────────────────────────────────────────────

export function email02Welcome(params: {
  studentName?: string;
  studentEmail?: string;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const firstName = firstNameOf(params.studentName, 'Student');
  const free = getFreeLimitsSummary(params.plansConfig);

  const subject = `Welcome to Boardly, ${firstName}!`;
  const preheader = `Your free account is ready — ${free.testsPerDay} tests every day and ${free.aiCreditsPerMonth} AI credits a month.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Here is what is waiting for you on the free plan:
    </p>
    ${renderChecklistRows(
      [
        '28,000+ board-style MCQs',
        `${free.testsPerDay.toLocaleString()} tests every day`,
        `${free.aiCreditsPerMonth.toLocaleString()} AI credits a month for help when you are stuck`,
      ],
      '#ffe4e6',
      '#e11d48'
    )}
    <div style="margin-top:22px;">
      ${renderPillButton('Take your first test', `${appUrl}/dashboard/practice`, '#e11d48')}
    </div>
    <p style="margin:18px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.6;color:#64748b;">
      Want more? Pro, Plus and Max unlock more tests, more AI credits and PDF downloads.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#e11d48',
    headerGradient: 'linear-gradient(135deg,#ff5e5b 0%,#e11d48 100%)',
    pillText: 'WELCOME',
    pillColor: '#e11d48',
    iconSymbol: '&#127881;',
    heading: `Welcome, ${firstName}!`,
    subtitle: 'Your free account is ready. Let us get you practicing.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    marketing: true,
    appUrl,
  });

  const text = [
    `Welcome, ${firstName}!`,
    'Your free account is ready. Let us get you practicing.',
    '',
    'Here is what is waiting for you on the free plan:',
    '- 28,000+ board-style MCQs',
    `- ${free.testsPerDay.toLocaleString()} tests every day`,
    `- ${free.aiCreditsPerMonth.toLocaleString()} AI credits a month for help when you are stuck`,
    '',
    `Take your first test: ${appUrl}/dashboard/practice`,
    '',
    'Want more? Pro, Plus and Max unlock more tests, more AI credits and PDF downloads.',
    `Manage email preferences: ${appUrl}/dashboard/settings?section=notifications`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. 03_password_reset
// ─────────────────────────────────────────────────────────────────────────────

export function email03PasswordReset(params: {
  resetUrl?: string;
  studentEmail?: string;
  expiresMinutes?: number;
  appUrl?: string;
}): BoardlyEmailOutput {
  const expiresMinutes = params.expiresMinutes ?? 30;
  const resetLink = params.resetUrl || '%LINK%';
  const subject = 'Reset your Boardly password';
  const preheader = `Tap to choose a new Boardly password. This link expires in ${expiresMinutes} minutes.`;

  const bodyHtml = `
    <p style="margin:0 0 18px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Tap the button below to choose a new password.
    </p>
    ${renderPillButton('Reset password', resetLink, '#1e2547')}
    <p style="margin:18px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.6;color:#64748b;">
      This link works once and expires in ${expiresMinutes} minutes. If you did not ask for this, ignore this email. Your password stays the same.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'SECURITY',
    pillColor: '#1e2547',
    iconSymbol: '&#128274;',
    heading: 'Reset your password',
    subtitle: 'We got a request to change your password.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl: params.appUrl,
  });

  const text = [
    'Reset your password — Boardly',
    'We got a request to change your password.',
    '',
    `Reset password: ${sanitizeEmailUrl(resetLink)}`,
    '',
    `This link works once and expires in ${expiresMinutes} minutes. If you did not ask for this, ignore this email. Your password stays the same.`,
    '',
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. 03b_password_changed
// ─────────────────────────────────────────────────────────────────────────────

export function email03bPasswordChanged(params: {
  studentEmail?: string;
  when?: Date | string | number;
  device?: string;
  location?: string;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const whenStr =
    typeof params.when === 'string' && params.when.includes('PKT')
      ? params.when
      : formatEmailPktDateTime(params.when);
  const deviceStr = String(params.device || 'Web browser').trim();
  const locationStr = String(params.location || 'Pakistan').trim();

  const subject = 'Your Boardly password was changed';
  const preheader = `Your password was updated on ${whenStr}.`;

  const bodyHtml = `
    ${renderInfoTileGrid([
      { label: 'WHEN', valueHtml: escapeEmailHtml(whenStr) },
      { label: 'DEVICE', valueHtml: escapeEmailHtml(deviceStr) },
      { label: 'LOCATION', valueHtml: escapeEmailHtml(locationStr) },
    ])}
    <div style="margin-top:16px;">
      ${renderAlertBox({
        label: "WASN'T YOU?",
        bodyHtml: `Reset your password right away and write to us at <a href="mailto:${SUPPORT_EMAIL}" style="color:#0f172a;font-weight:700;text-decoration:none;">${SUPPORT_EMAIL}</a>.`,
        bgColor: '#fef3c7',
        labelColor: '#b45309',
      })}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('Secure my account', `${appUrl}/forgot-password`, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#059669',
    headerGradient: 'linear-gradient(135deg,#10b981 0%,#059669 100%)',
    pillText: 'SECURITY',
    pillColor: '#059669',
    iconSymbol: '&#10003;',
    heading: 'Password changed',
    subtitle: 'Your Boardly password was just updated.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    'Password changed — Boardly',
    'Your Boardly password was just updated.',
    '',
    `When: ${whenStr}`,
    `Device: ${deviceStr}`,
    `Location: ${locationStr}`,
    '',
    `Wasn't you? Reset your password right away (${appUrl}/forgot-password) and write to us at ${SUPPORT_EMAIL}.`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. 03c_new_login
// ─────────────────────────────────────────────────────────────────────────────

export function email03cNewLogin(params: {
  studentEmail?: string;
  device?: string;
  location?: string;
  when?: Date | string | number;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const whenStr =
    typeof params.when === 'string' && params.when.includes('PKT')
      ? params.when
      : formatEmailPktDateTime(params.when);
  const deviceStr = String(params.device || 'New device').trim();
  const locationStr = String(params.location || 'Pakistan').trim();

  const subject = 'New sign-in to your Boardly account';
  const preheader = `We noticed a sign-in from ${deviceStr} (${whenStr}).`;

  const bodyHtml = `
    ${renderInfoTileGrid([
      { label: 'DEVICE', valueHtml: escapeEmailHtml(deviceStr) },
      { label: 'LOCATION', valueHtml: escapeEmailHtml(locationStr) },
      { label: 'TIME', valueHtml: escapeEmailHtml(whenStr) },
    ])}
    <p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      If this was you, there is nothing to do.
    </p>
    <div style="margin-top:14px;">
      ${renderAlertBox({
        label: 'NOT YOU?',
        bodyHtml: 'Change your password now so nobody else can get in.',
        bgColor: '#fef3c7',
        labelColor: '#b45309',
      })}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('Change password', `${appUrl}/dashboard/settings?section=security`, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'SECURITY',
    pillColor: '#1e2547',
    iconSymbol: '&#128276;',
    heading: 'New sign-in',
    subtitle: 'We noticed a sign-in to your account.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    'New sign-in — Boardly',
    'We noticed a sign-in to your account.',
    '',
    `Device: ${deviceStr}`,
    `Location: ${locationStr}`,
    `Time: ${whenStr}`,
    '',
    'If this was you, there is nothing to do.',
    `Not you? Change your password now: ${appUrl}/dashboard/settings?section=security`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. 04_order_confirmation
// ─────────────────────────────────────────────────────────────────────────────

export function email04OrderConfirmation(params: {
  studentName?: string;
  studentEmail?: string;
  plan: PaidPlanTier | string;
  billingCycle?: 'monthly' | 'annual' | string;
  planName?: string;
  orderId: string;
  paymentMethod: string;
  originalPkr?: number;
  discountPkr?: number;
  totalPkr: number;
  date?: Date | string | number;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const firstName = firstNameOf(params.studentName, 'Student');
  const planStyle = getPlanEmailStyle(params.plan, params.plansConfig);
  const isAnnual = String(params.billingCycle || '').toLowerCase() === 'annual';
  const cycleLabel = isAnnual ? 'Annual' : 'Monthly';
  const itemLabel = params.planName || `${planStyle.name} · ${cycleLabel}`;
  const defaultPrice = isAnnual ? planStyle.annualPricePkr : planStyle.monthlyPricePkr;
  const totalPkr = Math.max(0, Math.round(Number(params.totalPkr ?? defaultPrice)));
  const discountPkr = Math.max(0, Math.round(Number(params.discountPkr ?? 0)));
  const originalPkr = Math.max(
    totalPkr,
    Math.round(Number(params.originalPkr ?? totalPkr + discountPkr))
  );
  const dateLabel =
    typeof params.date === 'string' && !params.date.includes('T')
      ? params.date
      : formatEmailPktDate(params.date);

  const subject = `Order received: ${itemLabel} — Boardly`;
  const preheader = `Order ${params.orderId} received. We are verifying your ${params.paymentMethod} payment of PKR ${totalPkr.toLocaleString()}.`;

  const stepperHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background-color:#f8fafc;border-radius:12px;border-collapse:separate;">
      <tr>
        <td width="33%" align="center" valign="top" style="padding:14px 6px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:collapse;">
            <tr>
              <td width="24" height="24" align="center" valign="middle" bgcolor="#10b981" style="width:24px;height:24px;background-color:#10b981;border-radius:12px;font-family:${FONT_STACK};font-size:12px;font-weight:800;color:#ffffff;line-height:24px;">&#10003;</td>
            </tr>
          </table>
          <div style="margin-top:6px;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#0f172a;">Order received</div>
        </td>
        <td width="34%" align="center" valign="top" style="padding:14px 6px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:collapse;">
            <tr>
              <td width="24" height="24" align="center" valign="middle" bgcolor="#2563eb" style="width:24px;height:24px;background-color:#2563eb;border-radius:12px;font-family:${FONT_STACK};font-size:12px;font-weight:800;color:#ffffff;line-height:24px;">2</td>
            </tr>
          </table>
          <div style="margin-top:6px;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#0f172a;">Verifying payment</div>
        </td>
        <td width="33%" align="center" valign="top" style="padding:14px 6px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:collapse;">
            <tr>
              <td width="24" height="24" align="center" valign="middle" bgcolor="#e2e8f0" style="width:24px;height:24px;background-color:#e2e8f0;border-radius:12px;font-family:${FONT_STACK};font-size:12px;font-weight:700;color:#64748b;line-height:24px;">3</td>
            </tr>
          </table>
          <div style="margin-top:6px;font-family:${FONT_STACK};font-size:11px;font-weight:500;color:#94a3b8;">Plan active</div>
        </td>
      </tr>
    </table>
  `;

  const lineItemsHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:18px;">
      <tr>
        <td style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;color:#475569;border-bottom:1px solid #f1f5f9;">${escapeEmailHtml(itemLabel)}</td>
        <td align="right" style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#0f172a;border-bottom:1px solid #f1f5f9;">PKR ${originalPkr.toLocaleString()}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;color:#475569;border-bottom:1px solid #e2e8f0;">Coupon discount</td>
        <td align="right" style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#0f172a;border-bottom:1px solid #e2e8f0;">- PKR ${discountPkr.toLocaleString()}</td>
      </tr>
      <tr>
        <td style="padding:12px 0 6px 0;font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#0f172a;">Total</td>
        <td align="right" style="padding:12px 0 6px 0;font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#0f172a;">PKR ${totalPkr.toLocaleString()}</td>
      </tr>
    </table>
  `;

  const bodyHtml = `
    ${stepperHtml}
    ${lineItemsHtml}
    <div style="margin-top:14px;">
      ${renderInfoTileGrid([
        { label: 'ORDER ID', valueHtml: escapeEmailHtml(params.orderId) },
        { label: 'PAYMENT METHOD', valueHtml: escapeEmailHtml(params.paymentMethod) },
        { label: 'DATE', valueHtml: escapeEmailHtml(dateLabel) },
        { label: 'STATUS', valueHtml: 'Awaiting verification' },
      ])}
    </div>
    <p style="margin:18px 0 0 0;font-family:${FONT_STACK};font-size:13px;line-height:1.6;color:#475569;">
      You do not need to pay again. We will email you as soon as your plan is active.
    </p>
    <div style="margin-top:16px;">
      ${renderPillButton('View order', `${appUrl}/dashboard/plans`, '#2563eb')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#2563eb',
    headerGradient: 'linear-gradient(135deg,#3b82f6 0%,#1d4ed8 100%)',
    pillText: 'ORDER',
    pillColor: '#2563eb',
    iconSymbol: '&#129534;',
    heading: 'Order received',
    subtitle: `Thanks, ${firstName}. Here is your order summary.`,
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    'Order received — Boardly',
    `Thanks, ${firstName}. Here is your order summary.`,
    '',
    `${itemLabel}: PKR ${originalPkr.toLocaleString()}`,
    `Coupon discount: - PKR ${discountPkr.toLocaleString()}`,
    `Total: PKR ${totalPkr.toLocaleString()}`,
    '',
    `Order ID: ${params.orderId}`,
    `Payment method: ${params.paymentMethod}`,
    `Date: ${dateLabel}`,
    `Status: Awaiting verification`,
    '',
    'You do not need to pay again. We will email you as soon as your plan is active.',
    `View order: ${appUrl}/dashboard/plans`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. 05_payment_failed
// ─────────────────────────────────────────────────────────────────────────────

export function email05PaymentFailed(params: {
  studentName?: string;
  studentEmail?: string;
  orderId: string;
  amountPkr: number;
  reason: string;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const amountPkr = Math.max(0, Math.round(Number(params.amountPkr || 0)));
  const cleanReason =
    String(params.reason || '').trim() ||
    'The payment reference could not be verified.';

  const subject = "We couldn't verify your payment — Boardly";
  const preheader = `Order ${params.orderId} could not be verified yet. See the reason inside.`;

  const bodyHtml = `
    ${renderAlertBox({
      label: 'REASON',
      bodyHtml: escapeEmailMultiline(cleanReason),
      bgColor: '#fef3c7',
      labelColor: '#b45309',
    })}
    <div style="margin-top:14px;">
      ${renderInfoTileGrid([
        { label: 'ORDER ID', valueHtml: escapeEmailHtml(params.orderId) },
        { label: 'AMOUNT', valueHtml: `PKR ${amountPkr.toLocaleString()}` },
      ])}
    </div>
    <p style="margin:18px 0 0 0;font-family:${FONT_STACK};font-size:13px;line-height:1.6;color:#475569;">
      If you already paid, reply to this email with a screenshot of your payment and we will check it.
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:16px;">
      <tr>
        <td valign="middle">${renderPillButton('Try again', `${appUrl}/dashboard/plans`, '#ea580c')}</td>
        <td valign="middle" style="padding-left:16px;">
          <a href="${escapeEmailHtml(`${appUrl}/contact`)}" target="_blank" style="font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#475569;text-decoration:none;">
            Contact support
          </a>
        </td>
      </tr>
    </table>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#ea580c',
    headerGradient: 'linear-gradient(135deg,#f97316 0%,#ea580c 100%)',
    pillText: 'BILLING',
    pillColor: '#ea580c',
    iconSymbol: '&#9888;',
    heading: "We couldn't verify your payment",
    subtitle: 'Your plan was not activated yet.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    "We couldn't verify your payment — Boardly",
    'Your plan was not activated yet.',
    '',
    `Reason: ${cleanReason}`,
    `Order ID: ${params.orderId}`,
    `Amount: PKR ${amountPkr.toLocaleString()}`,
    '',
    'If you already paid, reply to this email with a screenshot of your payment and we will check it.',
    `Try again: ${appUrl}/dashboard/plans`,
    `Contact support: ${appUrl}/contact`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. 06_plan_activated (ONE function for pro / plus / max)
// ─────────────────────────────────────────────────────────────────────────────

export function email06PlanActivated(params: {
  plan: PaidPlanTier | string;
  planId?: string;
  planName?: string;
  billingCycle?: 'monthly' | 'annual' | 'custom' | string;
  durationDays?: number;
  studentName?: string;
  studentEmail?: string;
  activatedOn?: Date | string | number;
  validUntil: string;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const resolvedTier = resolvePaidPlanTier(params.plan, params.planId, params.planName);
  const style = getPlanEmailStyle(resolvedTier, params.plansConfig);
  const cycleNorm = resolvePlanBillingCycle({
    billingCycle: params.billingCycle,
    planId: params.planId,
    planName: params.planName,
    durationDays: params.durationDays,
  });
  const billingLabel =
    cycleNorm === 'annual'
      ? 'Annual plan'
      : cycleNorm === 'custom'
        ? 'Custom plan'
        : 'Monthly plan';
  const activatedOnStr =
    typeof params.activatedOn === 'string' && !params.activatedOn.includes('T')
      ? params.activatedOn
      : formatEmailPktDate(params.activatedOn);
  const validUntilStr =
    typeof params.validUntil === 'string' && !params.validUntil.includes('T')
      ? params.validUntil.trim() || 'Active'
      : formatEmailPktDate(params.validUntil);

  const subject = `${style.name} is active — Boardly`;
  const preheader = `Your ${style.name} (${billingLabel}) is active until ${validUntilStr} — ${style.testsPerDay.toLocaleString()} tests/day, ${style.aiCreditsPerMonth.toLocaleString()} AI credits/month, ${style.pdfsPerHour.toLocaleString()} PDFs/hour.`;

  const bodyHtml = `
    ${renderPlanMetricsBox(style, billingLabel)}
    <div style="margin-top:16px;">
      ${renderInfoTileGrid([
        { label: 'ACTIVATED ON', valueHtml: escapeEmailHtml(activatedOnStr) },
        { label: 'VALID UNTIL', valueHtml: escapeEmailHtml(validUntilStr) },
      ])}
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${style.softBg}" style="background-color:${style.softBg};border:1px solid ${style.borderTint};border-radius:12px;border-collapse:separate;margin-top:16px;">
      <tr>
        <td style="padding:14px 16px;">
          <div style="font-family:${FONT_STACK};font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:${style.textTint};line-height:1.3;margin-bottom:8px;">
            INCLUDED IN ${escapeEmailHtml(style.name.toUpperCase())}
          </div>
          ${renderChecklistRows(style.includedHighlights, '#ffffff', style.accent)}
        </td>
      </tr>
    </table>
    <div style="margin-top:18px;">
      ${renderPillButton('Start practicing', `${appUrl}/dashboard/practice`, style.accent)}
    </div>
    <p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.5;color:#64748b;">
      Your receipt and plan details are saved in Plans &amp; billing.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: style.accent,
    headerGradient: `linear-gradient(135deg,${style.gradientStart} 0%,${style.gradientEnd} 100%)`,
    pillText: style.name.toUpperCase(),
    pillColor: style.accent,
    iconSymbol: escapeEmailHtml(style.symbol),
    iconColor: style.accent,
    heading: `${style.name} is active`,
    subtitle: `${style.tagline} — ${style.description}.`,
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    `${style.name} is active — Boardly`,
    `${style.tagline} — ${style.description}.`,
    '',
    `${style.name} (${billingLabel})`,
    ...style.includedHighlights.map((item) => `- ${item}`),
    '',
    `Activated on: ${activatedOnStr}`,
    `Valid until: ${validUntilStr}`,
    '',
    `Start practicing: ${appUrl}/dashboard/practice`,
    'Your receipt and plan details are saved in Plans & billing.',
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. 07_receipt (Paid activations only — never for 100% free coupon passes)
// ─────────────────────────────────────────────────────────────────────────────

export function email07Receipt(params: {
  studentEmail?: string;
  plan: PaidPlanTier | string;
  billingCycle?: 'monthly' | 'annual' | string;
  planName?: string;
  receiptNo: string;
  paymentMethod: string;
  originalPkr?: number;
  discountPkr?: number;
  totalPaidPkr: number;
  paidOn?: Date | string | number;
  validUntil: string;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): BoardlyEmailOutput {
  const style = getPlanEmailStyle(params.plan, params.plansConfig);
  const isAnnual = String(params.billingCycle || '').toLowerCase() === 'annual';
  const cycleLabel = isAnnual ? 'Annual' : 'Monthly';
  const itemLabel = params.planName || `${style.name} · ${cycleLabel}`;
  const defaultPrice = isAnnual ? style.annualPricePkr : style.monthlyPricePkr;
  const totalPaidPkr = Math.max(0, Math.round(Number(params.totalPaidPkr ?? defaultPrice)));
  const discountPkr = Math.max(0, Math.round(Number(params.discountPkr ?? 0)));
  const originalPkr = Math.max(
    totalPaidPkr,
    Math.round(Number(params.originalPkr ?? totalPaidPkr + discountPkr))
  );
  const paidOnStr =
    typeof params.paidOn === 'string' && !params.paidOn.includes('T')
      ? params.paidOn
      : formatEmailPktDate(params.paidOn);

  const subject = `Payment receipt ${params.receiptNo} — Boardly`;
  const preheader = `Receipt ${params.receiptNo}: PKR ${totalPaidPkr.toLocaleString()} paid for ${itemLabel}.`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
      <tr>
        <td style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;color:#475569;border-bottom:1px solid #f1f5f9;">${escapeEmailHtml(itemLabel)}</td>
        <td align="right" style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#0f172a;border-bottom:1px solid #f1f5f9;">PKR ${originalPkr.toLocaleString()}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;color:#475569;border-bottom:1px solid #e2e8f0;">Coupon discount</td>
        <td align="right" style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#0f172a;border-bottom:1px solid #e2e8f0;">- PKR ${discountPkr.toLocaleString()}</td>
      </tr>
      <tr>
        <td style="padding:12px 0 6px 0;font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#0f172a;">
          Total paid&nbsp;&nbsp;<span style="display:inline-block;background-color:#d1fae5;color:#065f46;font-size:10px;font-weight:800;letter-spacing:0.05em;padding:3px 7px;border-radius:999px;vertical-align:middle;">PAID</span>
        </td>
        <td align="right" style="padding:12px 0 6px 0;font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#0f172a;">PKR ${totalPaidPkr.toLocaleString()}</td>
      </tr>
    </table>
    <div style="margin-top:16px;">
      ${renderInfoTileGrid([
        { label: 'RECEIPT NO.', valueHtml: escapeEmailHtml(params.receiptNo) },
        { label: 'PAID WITH', valueHtml: escapeEmailHtml(params.paymentMethod) },
        { label: 'PLAN VALID UNTIL', valueHtml: escapeEmailHtml(params.validUntil) },
        { label: 'BILLED TO', valueHtml: escapeEmailHtml(params.studentEmail || 'Student') },
      ])}
    </div>
    <p style="margin:18px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.5;color:#64748b;">
      All Pro, Plus and Max purchases are final and non-refundable.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#059669',
    headerGradient: 'linear-gradient(135deg,#10b981 0%,#059669 100%)',
    pillText: 'RECEIPT',
    pillColor: '#059669',
    iconSymbol: '&#10003;',
    heading: 'Payment received',
    subtitle: `Receipt ${params.receiptNo} · ${paidOnStr}`,
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl: params.appUrl,
  });

  const text = [
    'Payment received — Boardly',
    `Receipt ${params.receiptNo} · ${paidOnStr}`,
    '',
    `${itemLabel}: PKR ${originalPkr.toLocaleString()}`,
    `Coupon discount: - PKR ${discountPkr.toLocaleString()}`,
    `Total paid (PAID): PKR ${totalPaidPkr.toLocaleString()}`,
    '',
    `Receipt No.: ${params.receiptNo}`,
    `Paid with: ${params.paymentMethod}`,
    `Plan valid until: ${params.validUntil}`,
    `Billed to: ${params.studentEmail || 'Student'}`,
    '',
    'All Pro, Plus and Max purchases are final and non-refundable.',
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 10. 08_coupon_pass (ONE function for pro / plus / max — 100% coupon passes)
// ─────────────────────────────────────────────────────────────────────────────

export function email08CouponPass(params: {
  plan: PaidPlanTier | string;
  planId?: string;
  planName?: string;
  billingCycle?: 'monthly' | 'annual' | string;
  durationDays?: number;
  couponCode: string;
  studentName?: string;
  studentEmail?: string;
  activatedOn?: Date | string | number;
  validUntil: string;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const resolvedTier = resolvePaidPlanTier(params.plan, params.planId, params.planName);
  const style = getPlanEmailStyle(resolvedTier, params.plansConfig);
  const cycleNorm = resolvePlanBillingCycle({
    billingCycle: params.billingCycle,
    planId: params.planId,
    planName: params.planName,
    durationDays: params.durationDays,
  });
  const billingLabel =
    cycleNorm === 'annual'
      ? 'Annual pass (100% off coupon)'
      : 'Monthly pass (100% off coupon)';
  const activatedOnStr =
    typeof params.activatedOn === 'string' && !params.activatedOn.includes('T')
      ? params.activatedOn
      : formatEmailPktDate(params.activatedOn);
  const validUntilStr =
    typeof params.validUntil === 'string' && !params.validUntil.includes('T')
      ? params.validUntil.trim() || 'Active'
      : formatEmailPktDate(params.validUntil);
  const cleanCode = String(params.couponCode || '').trim().toUpperCase();

  const subject = `Your free ${style.name} pass is active — Boardly`;
  const preheader = `Coupon ${cleanCode} unlocked ${style.name} until ${validUntilStr} (${style.testsPerDay.toLocaleString()} tests/day, ${style.aiCreditsPerMonth.toLocaleString()} AI credits/month).`;

  const bodyHtml = `
    ${renderPlanMetricsBox(style, billingLabel)}
    <div style="margin-top:16px;">
      ${renderInfoTileGrid([
        { label: 'COUPON CODE', valueHtml: `<span style="font-family:${MONO_STACK};">${escapeEmailHtml(cleanCode)}</span>` },
        { label: 'AMOUNT PAID', valueHtml: 'PKR 0 (100% off)' },
        { label: 'ACTIVATED ON', valueHtml: escapeEmailHtml(activatedOnStr) },
        { label: 'VALID UNTIL', valueHtml: escapeEmailHtml(validUntilStr) },
      ])}
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${style.softBg}" style="background-color:${style.softBg};border:1px solid ${style.borderTint};border-radius:12px;border-collapse:separate;margin-top:16px;">
      <tr>
        <td style="padding:14px 16px;">
          <div style="font-family:${FONT_STACK};font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:${style.textTint};line-height:1.3;margin-bottom:8px;">
            INCLUDED IN ${escapeEmailHtml(style.name.toUpperCase())}
          </div>
          ${renderChecklistRows(style.includedHighlights, '#ffffff', style.accent)}
        </td>
      </tr>
    </table>
    <div style="margin-top:18px;">
      ${renderPillButton('Start practicing', `${appUrl}/dashboard/practice`, style.accent)}
    </div>
    <p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.5;color:#64748b;">
      Activated free with coupon ${escapeEmailHtml(cleanCode)}. No payment was charged.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: style.accent,
    headerGradient: `linear-gradient(135deg,${style.gradientStart} 0%,${style.gradientEnd} 100%)`,
    pillText: style.name.toUpperCase(),
    pillColor: style.accent,
    iconSymbol: escapeEmailHtml(style.symbol),
    iconColor: style.accent,
    heading: `${style.name} pass is active`,
    subtitle: `Unlocked free with coupon ${cleanCode}. ${style.description}.`,
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    `${style.name} pass is active — Boardly`,
    `Unlocked free with coupon ${cleanCode}. ${style.description}.`,
    '',
    `${style.name} (${billingLabel})`,
    ...style.includedHighlights.map((item) => `- ${item}`),
    '',
    `Coupon code: ${cleanCode}`,
    'Amount paid: PKR 0 (100% off)',
    `Activated on: ${activatedOnStr}`,
    `Valid until: ${validUntilStr}`,
    '',
    `Start practicing: ${appUrl}/dashboard/practice`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 11. 09_plan_expiring (Reads Free limits dynamically from PLANS)
// ─────────────────────────────────────────────────────────────────────────────

export function email09PlanExpiring(params: {
  plan: PaidPlanTier | string;
  daysLeft?: number;
  expiresOn: string;
  studentName?: string;
  studentEmail?: string;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const style = getPlanEmailStyle(params.plan, params.plansConfig);
  const free = getFreeLimitsSummary(params.plansConfig);
  const daysLeft = Math.max(1, Math.round(Number(params.daysLeft ?? 3)));
  const dayUnit = daysLeft === 1 ? 'day' : 'days';

  const subject = `${style.shortName} ends in ${daysLeft} ${dayUnit} — Boardly`;
  const preheader = `Renew ${style.name} before ${params.expiresOn} to keep everything you have now.`;

  const bodyHtml = `
    ${renderAlertBox({
      label: `WHAT CHANGES ON ${params.expiresOn.toUpperCase()}`,
      bodyHtml: `Your account returns to Free: ${escapeEmailHtml(free.summarySentence)}.`,
      bgColor: '#fef3c7',
      labelColor: '#b45309',
    })}
    <div style="margin-top:18px;">
      ${renderPillButton(`Renew ${style.shortName}`, `${appUrl}/dashboard/plans`, '#ea580c')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#ea580c',
    headerGradient: 'linear-gradient(135deg,#f97316 0%,#ea580c 100%)',
    pillText: 'BILLING',
    pillColor: '#ea580c',
    iconSymbol: '&#9200;',
    heading: `${style.shortName} ends in ${daysLeft} ${dayUnit}`,
    subtitle: 'Renew to keep everything you have now.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    `${style.shortName} ends in ${daysLeft} ${dayUnit} — Boardly`,
    'Renew to keep everything you have now.',
    '',
    `What changes on ${params.expiresOn}:`,
    `Your account returns to Free: ${free.summarySentence}.`,
    '',
    `Renew ${style.shortName}: ${appUrl}/dashboard/plans`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 12. 10_plan_ended (Reads Free limits dynamically from PLANS)
// ─────────────────────────────────────────────────────────────────────────────

export function email10PlanEnded(params: {
  plan: PaidPlanTier | string;
  endedOn: string;
  studentName?: string;
  studentEmail?: string;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const style = getPlanEmailStyle(params.plan, params.plansConfig);
  const free = getFreeLimitsSummary(params.plansConfig);

  const subject = `Your ${style.name} plan has ended — Boardly`;
  const preheader = `Your account returned to Free on ${params.endedOn}. All your progress is safe.`;

  const bodyHtml = `
    ${renderAlertBox({
      label: 'NOW ON FREE PLAN',
      bodyHtml: `Your account has returned to Free: ${escapeEmailHtml(free.summarySentence)}. All your progress and history are safe.`,
      bgColor: '#f8fafc',
      labelColor: '#475569',
    })}
    <div style="margin-top:14px;">
      ${renderInfoTileGrid([
        { label: 'PREVIOUS PLAN', valueHtml: escapeEmailHtml(style.name) },
        { label: 'ENDED ON', valueHtml: escapeEmailHtml(params.endedOn) },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton(`Renew ${style.shortName}`, `${appUrl}/dashboard/plans`, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#334155 0%,#1e2547 100%)',
    pillText: 'BILLING',
    pillColor: '#1e2547',
    iconSymbol: '&#128203;',
    heading: `${style.shortName} has ended`,
    subtitle: 'Your account is back on Boardly Free.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    `${style.shortName} has ended — Boardly`,
    'Your account is back on Boardly Free.',
    '',
    `Your account has returned to Free: ${free.summarySentence}. All your progress and history are safe.`,
    `Previous plan: ${style.name}`,
    `Ended on: ${params.endedOn}`,
    '',
    `Renew ${style.shortName}: ${appUrl}/dashboard/plans`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 13. 11_limit_reached (Reads AI credit limit dynamically from PLANS)
// ─────────────────────────────────────────────────────────────────────────────

export function email11LimitReached(params: {
  plan?: 'free' | PaidPlanTier | string;
  creditsUsed?: number;
  creditsLimit?: number;
  resetDateLabel: string;
  studentEmail?: string;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const cfg = normalizePlansConfig((params.plansConfig as Record<string, any>) || DEFAULT_PLANS_CONFIG);
  const planKey = String(params.plan || 'free').trim().toLowerCase();
  const planLimit =
    planKey === 'max'
      ? cfg.max.aiCreditsPerMonth
      : planKey === 'plus'
        ? cfg.plus.aiCreditsPerMonth
        : planKey === 'pro'
          ? cfg.pro.aiCreditsPerMonth
          : cfg.free.aiCreditsPerMonth;
  const limit = Math.max(1, Math.round(Number(params.creditsLimit ?? planLimit)));
  const used = Math.max(0, Math.round(Number(params.creditsUsed ?? limit)));
  const pct = Math.min(100, Math.max(5, Math.round((used / limit) * 100)));

  const subject = "You've used all your AI credits — Boardly";
  const preheader = `${used.toLocaleString()} of ${limit.toLocaleString()} credits used. Your credits reset on ${params.resetDateLabel}.`;

  const bodyHtml = `
    <div style="font-family:${FONT_STACK};font-size:12px;font-weight:700;color:#0f172a;margin-bottom:8px;">
      ${used.toLocaleString()} of ${limit.toLocaleString()} credits used
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fed7aa" style="background-color:#fed7aa;border-radius:999px;border-collapse:collapse;">
      <tr>
        <td width="${pct}%" height="8" bgcolor="#ea580c" style="height:8px;background-color:#ea580c;border-radius:999px;font-size:0;line-height:0;">&nbsp;</td>
        ${pct < 100 ? `<td width="${100 - pct}%" height="8" style="height:8px;font-size:0;line-height:0;">&nbsp;</td>` : ''}
      </tr>
    </table>
    <p style="margin:18px 0 0 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Upgrade to get more credits right now, or wait for your monthly reset.
    </p>
    <div style="margin-top:18px;">
      ${renderPillButton('See plans', `${appUrl}/dashboard/plans`, '#ea580c')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#ea580c',
    headerGradient: 'linear-gradient(135deg,#f97316 0%,#ea580c 100%)',
    pillText: 'USAGE',
    pillColor: '#ea580c',
    iconSymbol: '&#9889;',
    heading: "You've used all your AI credits",
    subtitle: `Your credits come back on ${params.resetDateLabel}.`,
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    "You've used all your AI credits — Boardly",
    `Your credits come back on ${params.resetDateLabel}.`,
    '',
    `${used.toLocaleString()} of ${limit.toLocaleString()} credits used.`,
    'Upgrade to get more credits right now, or wait for your monthly reset.',
    '',
    `See plans: ${appUrl}/dashboard/plans`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 14. 12_examiner_approved & 13_examiner_declined
// ─────────────────────────────────────────────────────────────────────────────

export function email12ExaminerApproved(params: {
  studentName?: string;
  studentEmail?: string;
  ctaPath?: string;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const ctaUrl = `${appUrl}${params.ctaPath && params.ctaPath.startsWith('/') ? params.ctaPath : '/dashboard/captain'}`;

  const subject = "You're an Examiner on Boardly!";
  const preheader = 'Your Examiner application was approved. Create and publish tests for students.';

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      As an Examiner you can:
    </p>
    ${renderChecklistRows(
      [
        'Create tests with your own questions and time limits',
        'Save drafts and publish tests live for every student',
        'Edit or unpublish your own tests any time',
      ],
      '#d1fae5',
      '#059669'
    )}
    <div style="margin-top:22px;">
      ${renderPillButton('Create your first test', ctaUrl, '#059669')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#059669',
    headerGradient: 'linear-gradient(135deg,#10b981 0%,#059669 100%)',
    pillText: 'EXAMINER',
    pillColor: '#059669',
    iconSymbol: '&#127891;',
    heading: "You're an Examiner!",
    subtitle: 'Your application was approved.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    "You're an Examiner! — Boardly",
    'Your application was approved.',
    '',
    'As an Examiner you can:',
    '- Create tests with your own questions and time limits',
    '- Save drafts and publish tests live for every student',
    '- Edit or unpublish your own tests any time',
    '',
    `Create your first test: ${ctaUrl}`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function email13ExaminerDeclined(params: {
  studentName?: string;
  studentEmail?: string;
  note?: string;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const firstName = firstNameOf(params.studentName, 'Student');
  const cleanNote = String(params.note || '').trim();

  const subject = 'Update on your Examiner application — Boardly';
  const preheader = 'We reviewed your Boardly Examiner application. See the reviewer note inside.';

  const bodyHtml = `
    <p style="margin:0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Hi ${escapeEmailHtml(firstName)}, thank you for applying to become a Boardly Examiner. We aren't able to approve your application right now.
    </p>
    ${
      cleanNote
        ? `<div style="margin-top:16px;">
            ${renderAlertBox({
              label: 'REVIEWER NOTE',
              bodyHtml: escapeEmailMultiline(cleanNote),
              bgColor: '#fef3c7',
              labelColor: '#b45309',
            })}
          </div>`
        : ''
    }
    <p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:13px;line-height:1.6;color:#475569;">
      You can keep practicing and apply again once you meet the criteria.
    </p>
    <div style="margin-top:18px;">
      ${renderPillButton('Go to dashboard', `${appUrl}/dashboard`, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#334155',
    headerGradient: 'linear-gradient(135deg,#475569 0%,#1e293b 100%)',
    pillText: 'EXAMINER',
    pillColor: '#334155',
    iconSymbol: '&#128221;',
    heading: 'Update on your Examiner application',
    subtitle: 'We reviewed your application.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    'Update on your Examiner application — Boardly',
    '',
    `Hi ${firstName}, thank you for applying to become a Boardly Examiner. We aren't able to approve your application right now.`,
    ...(cleanNote ? ['', `Reviewer note: ${cleanNote}`] : []),
    '',
    'You can keep practicing and apply again once you meet the criteria.',
    `Go to dashboard: ${appUrl}/dashboard`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 15. 14_new_test_published (Marketing style)
// ─────────────────────────────────────────────────────────────────────────────

export function email14NewTestPublished(params: {
  testTitle: string;
  subjectName?: string;
  examinerName: string;
  questionCount?: number;
  timeLimitMinutes?: number;
  testUrl?: string;
  studentEmail?: string;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const targetUrl = sanitizeEmailUrl(params.testUrl || `${appUrl}/dashboard/practice`, `${appUrl}/dashboard/practice`);
  const subjectLabel = String(params.subjectName || 'Mixed Subjects').trim();
  const qCount = Math.max(0, Math.round(Number(params.questionCount ?? 0)));
  const minutes = Math.max(0, Math.round(Number(params.timeLimitMinutes ?? 0)));

  const subject = `New test published: ${params.testTitle} — Boardly`;
  const preheader = `${params.examinerName} just published "${params.testTitle}" on Boardly.`;

  const bodyHtml = `
    ${renderInfoTileGrid([
      { label: 'SUBJECT', valueHtml: escapeEmailHtml(subjectLabel) },
      { label: 'EXAMINER', valueHtml: escapeEmailHtml(params.examinerName || 'Boardly Examiner') },
      ...(qCount > 0 ? [{ label: 'QUESTIONS', valueHtml: `${qCount.toLocaleString()} MCQs` }] : []),
      ...(minutes > 0 ? [{ label: 'TIME LIMIT', valueHtml: `${minutes.toLocaleString()} min` }] : []),
    ])}
    <div style="margin-top:20px;">
      ${renderPillButton('Start test', targetUrl, '#4f46e5')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#4f46e5',
    headerGradient: 'linear-gradient(135deg,#6366f1 0%,#4f46e5 100%)',
    pillText: 'NEW TEST',
    pillColor: '#4f46e5',
    iconSymbol: '&#128221;',
    heading: params.testTitle,
    subtitle: `Published by ${params.examinerName || 'Boardly Examiner'}`,
    bodyHtml,
    recipientEmail: params.studentEmail,
    marketing: true,
    appUrl,
  });

  const text = [
    `New test published: ${params.testTitle} — Boardly`,
    `Published by ${params.examinerName || 'Boardly Examiner'}`,
    '',
    `Subject: ${subjectLabel}`,
    ...(qCount > 0 ? [`Questions: ${qCount}`] : []),
    ...(minutes > 0 ? [`Time limit: ${minutes} min`] : []),
    '',
    `Start test: ${targetUrl}`,
    `Manage email preferences: ${appUrl}/dashboard/settings?section=notifications`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 16. 15_announcement (Marketing style)
// ─────────────────────────────────────────────────────────────────────────────

export function email15Announcement(params: {
  title: string;
  message: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  studentEmail?: string;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const ctaLabel = String(params.ctaLabel || 'Open Boardly').trim();
  const ctaUrl = sanitizeEmailUrl(params.ctaUrl || `${appUrl}/dashboard`, `${appUrl}/dashboard`);

  const subject = `${params.title} — Boardly`;
  const preheader = String(params.message || '').trim().slice(0, 140);

  const bodyHtml = `
    <p style="margin:0;font-family:${FONT_STACK};font-size:14px;line-height:1.65;color:#1e293b;word-break:break-word;">
      ${escapeEmailMultiline(params.message)}
    </p>
    <div style="margin-top:22px;">
      ${renderPillButton(ctaLabel, ctaUrl, '#e11d48')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#e11d48',
    headerGradient: 'linear-gradient(135deg,#ff5e5b 0%,#e11d48 100%)',
    pillText: 'ANNOUNCEMENT',
    pillColor: '#e11d48',
    iconSymbol: '&#128227;',
    heading: params.title,
    subtitle: params.subtitle || 'Update from the Boardly team.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    marketing: true,
    appUrl,
  });

  const text = [
    `${params.title} — Boardly`,
    '',
    String(params.message || '').trim(),
    '',
    `${ctaLabel}: ${ctaUrl}`,
    `Manage email preferences: ${appUrl}/dashboard/settings?section=notifications`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 17. 16_contact_inquiry_admin
// ─────────────────────────────────────────────────────────────────────────────

export function email16ContactInquiryAdmin(params: {
  name: string;
  email: string;
  phone?: string;
  pageUrl?: string;
  message: string;
  submittedAt?: Date | string | number;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.submittedAt);
  const safePageUrl = sanitizeEmailUrl(params.pageUrl || `${appUrl}/contact`, `${appUrl}/contact`);
  const cleanEmail = sanitizeHeaderText(params.email);
  const replyHref = `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(
    `Re: Your message to Boardly`
  )}`;

  const subject = `[Boardly] New inquiry from ${params.name}`;
  const preheader = `From ${params.name} (${cleanEmail}): ${String(params.message || '').slice(0, 100)}`;

  const bodyHtml = `
    ${renderInfoTileGrid([
      { label: 'NAME', valueHtml: escapeEmailHtml(params.name) },
      {
        label: 'EMAIL',
        valueHtml: `<a href="mailto:${escapeEmailHtml(cleanEmail)}" style="color:#2563eb;text-decoration:none;font-weight:700;">${escapeEmailHtml(cleanEmail)}</a>`,
      },
      {
        label: 'PHONE / WHATSAPP',
        valueHtml: escapeEmailHtml(params.phone?.trim() || 'Not provided'),
      },
      {
        label: 'PAGE',
        valueHtml: `<a href="${escapeEmailHtml(safePageUrl)}" target="_blank" style="color:#2563eb;text-decoration:none;font-weight:700;">${escapeEmailHtml(safePageUrl)}</a>`,
      },
    ])}
    <div style="margin-top:14px;">
      ${renderAlertBox({
        label: 'MESSAGE',
        bodyHtml: escapeEmailMultiline(params.message),
        bgColor: '#f8fafc',
        labelColor: '#64748b',
        textColor: '#0f172a',
      })}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('Reply to student', replyHref, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'ADMIN NOTICE',
    pillColor: '#1e2547',
    iconSymbol: '&#9993;',
    heading: 'New student inquiry',
    subtitle: `From ${params.name} · ${timeStr}`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    'New student inquiry — Boardly',
    `From ${params.name} · ${timeStr}`,
    '',
    `Name: ${params.name}`,
    `Email: ${cleanEmail}`,
    `Phone / WhatsApp: ${params.phone?.trim() || 'Not provided'}`,
    `Page: ${safePageUrl}`,
    '',
    'Message:',
    String(params.message || '').trim(),
    '',
    'Reply directly to this email to reach the student.',
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 18. 17_contact_autoreply
// ─────────────────────────────────────────────────────────────────────────────

export function email17ContactAutoreply(params: {
  name: string;
  email: string;
  message: string;
  appUrl?: string;
}): BoardlyEmailOutput {
  const firstName = firstNameOf(params.name, 'there');
  const cleanEmail = sanitizeHeaderText(params.email);
  const subject = 'We got your message — Boardly';
  const preheader = `Thanks for writing to Boardly, ${firstName}. We will reply to ${cleanEmail}.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      We will reply to you at <strong style="color:#0f172a;">${escapeEmailHtml(cleanEmail)}</strong>. Here is what you sent us:
    </p>
    ${renderAlertBox({
      label: 'YOUR MESSAGE',
      bodyHtml: escapeEmailMultiline(params.message),
      bgColor: '#fff1f2',
      labelColor: '#e11d48',
      textColor: '#1e293b',
    })}
    <p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.6;color:#64748b;">
      You do not need to send it again.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#e11d48',
    headerGradient: 'linear-gradient(135deg,#ff5e5b 0%,#e11d48 100%)',
    pillText: 'SUPPORT',
    pillColor: '#e11d48',
    iconSymbol: '&#9993;',
    heading: 'We got your message',
    subtitle: `Thanks for writing to Boardly, ${firstName}.`,
    bodyHtml,
    recipientEmail: cleanEmail,
    appUrl: params.appUrl,
  });

  const text = [
    'We got your message — Boardly',
    `Thanks for writing to Boardly, ${firstName}.`,
    '',
    `We will reply to you at ${cleanEmail}. Here is what you sent us:`,
    '',
    String(params.message || '').trim(),
    '',
    'You do not need to send it again.',
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 19. AUTH CODE (LOGIN 2FA & 2FA RECOVERY) & SECURITY ALERT
// ─────────────────────────────────────────────────────────────────────────────

export function email01bAuthCode(params: {
  code: string;
  purpose: 'signup' | 'login' | '2fa_recovery' | string;
  studentName?: string;
  studentEmail?: string;
  fallbackVerifyUrl?: string;
  expiresMinutes?: number;
  appUrl?: string;
}): BoardlyEmailOutput {
  if (params.purpose === 'signup') {
    return email01VerifyEmail({
      code: params.code,
      verifyUrl: params.fallbackVerifyUrl,
      studentEmail: params.studentEmail,
      expiresMinutes: params.expiresMinutes,
      appUrl: params.appUrl,
    });
  }

  const expiresMinutes = params.expiresMinutes ?? 10;
  const rawCode = String(params.code || '').replace(/\s+/g, '');
  const formattedCode =
    rawCode.length === 6
      ? `${rawCode.slice(0, 3).split('').join(' ')}&nbsp;&nbsp;&nbsp;${rawCode.slice(3).split('').join(' ')}`
      : escapeEmailHtml(rawCode || '------');
  const firstName = firstNameOf(params.studentName, 'Student');
  const isRecovery = params.purpose === '2fa_recovery';

  const subject = isRecovery
    ? 'Boardly 2FA Recovery — 6-digit verification code'
    : 'Your Boardly two-step login code';
  const heading = isRecovery ? 'Confirm your 2FA recovery request' : 'Confirm your sign-in';
  const subtitle = isRecovery
    ? `Hi ${firstName}, enter this code to schedule turning off two-step verification after a 24-hour security wait.`
    : `Hi ${firstName}, enter this 6-digit verification code to complete signing in to Boardly.`;
  const preheader = `Your 6-digit code is ${rawCode}. Expires in ${expiresMinutes} minutes.`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background-color:#f8fafc;border:1.5px dashed #cbd5e1;border-radius:12px;border-collapse:separate;">
      <tr>
        <td align="center" style="padding:22px 16px;font-family:${MONO_STACK};font-size:30px;font-weight:800;letter-spacing:0.1em;color:#0f172a;line-height:1.2;">
          ${formattedCode}
        </td>
      </tr>
    </table>
    <p style="margin:18px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.6;color:#64748b;">
      This code expires in <strong style="color:#0f172a;">${expiresMinutes} minutes</strong> and can only be used once. Never share this code with anyone.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'SECURITY',
    pillColor: '#1e2547',
    iconSymbol: '&#128272;',
    heading,
    subtitle,
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl: params.appUrl,
  });

  const text = [
    `${heading} — Boardly`,
    '',
    `Hi ${firstName},`,
    '',
    `Your 6-digit verification code is: ${rawCode}`,
    '',
    `This code expires in ${expiresMinutes} minutes and can only be used once. Never share this code with anyone.`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function email03dSecurityAlert(params: {
  studentName?: string;
  studentEmail?: string;
  title: string;
  message: string;
  eventType?: string;
  appUrl?: string;
}): BoardlyEmailOutput {
  const appUrl = normalizeAppUrl(params.appUrl);
  const firstName = firstNameOf(params.studentName, 'Student');
  const subject = `Boardly Security Alert — ${params.title}`;
  const preheader = `${params.title}: ${String(params.message || '').slice(0, 120)}`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Hi <strong style="color:#0f172a;">${escapeEmailHtml(firstName)}</strong>,
    </p>
    ${renderAlertBox({
      label: 'SECURITY NOTICE',
      bodyHtml: escapeEmailMultiline(params.message),
      bgColor: '#fef2f2',
      labelColor: '#dc2626',
      textColor: '#1e293b',
    })}
    <div style="margin-top:18px;">
      ${renderPillButton('Review security settings', `${appUrl}/dashboard/settings?section=security`, '#dc2626')}
    </div>
    <p style="margin:16px 0 0 0;font-family:${FONT_STACK};font-size:12px;line-height:1.6;color:#64748b;">
      If you did not make this change, review your security settings on Boardly immediately or contact ${SUPPORT_EMAIL}.
    </p>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#dc2626',
    headerGradient: 'linear-gradient(135deg,#ef4444 0%,#b91c1c 100%)',
    pillText: 'SECURITY',
    pillColor: '#dc2626',
    iconSymbol: '&#9888;',
    heading: params.title,
    subtitle: 'Important update about your Boardly account security.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    `${params.title} — Boardly`,
    '',
    `Hi ${firstName},`,
    '',
    params.message,
    '',
    `Review security settings: ${appUrl}/dashboard/settings?section=security`,
    `If you did not make this change, please review your security settings on Boardly immediately.`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 20. SHARED TRANSACTIONAL TYPES, HELPERS & UNIFIED TABLE BUILDERS
// ─────────────────────────────────────────────────────────────────────────────

export type EmailEventType =
  | 'welcome_onboarding'
  | 'password_changed'
  | 'new_login'
  | 'koban_purchase_request'
  | 'koban_purchase_approved'
  | 'koban_purchase_rejected'
  | 'koban_receipt'
  | 'pro_request_received'
  | 'pro_activated'
  | 'plan_receipt'
  | 'coupon_pass_activated'
  | 'pro_request_rejected'
  | 'plan_expiry_reminder'
  | 'plan_expired'
  | 'ai_limit_reached'
  | 'test_started'
  | 'test_completed'
  | 'new_test_published'
  | 'announcement_broadcast'
  | 'daily_admin_digest'
  | 'application_submitted'
  | 'application_approved'
  | 'application_rejected'
  | 'application_decision'
  | 'examiner_approved'
  | 'examiner_declined'
  | 'referral_confirmed'
  | 'referral_reward_credited'
  | 'contact_inquiry_admin'
  | 'contact_autoreply'
  | 'admin_sample_test'
  | 'admin_test_email';

export type TransactionalEmailEventType = EmailEventType;

export type KobanReceiptSubType =
  | 'store_purchase'
  | 'pro_pass_purchase'
  | 'plus_pass_purchase'
  | 'daily_claim'
  | 'daily_checkin'
  | 'milestone_claim'
  | 'referral_reward'
  | 'admin_grant'
  | 'captain_allotment'
  | 'koban_purchase_approved'
  | 'koban_purchase_rejected';

export interface EmailNotificationPreferences {
  testStarted: boolean;
  smallKobanReceipts: boolean;
  marketingTips: boolean;
}

export const DEFAULT_EMAIL_PREFERENCES: EmailNotificationPreferences = {
  testStarted: false,
  smallKobanReceipts: true,
  marketingTips: true,
};

export interface SubjectBreakdownRow {
  subject: string;
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  accuracyPercent: number;
}

export interface KobanReceiptLineItem {
  id?: string;
  name: string;
  category?: string;
  priceKobans: number;
}

export interface RenderedEmailTemplate extends BoardlyEmailOutput {
  isOptional?: boolean;
  optionalCategory?: keyof EmailNotificationPreferences;
}

export const EMAIL_EVENT_LABELS: Record<string, string> = {
  STORE_PURCHASE: 'Store purchase',
  PRO_PASS_PURCHASE: 'Pro pass purchase',
  PLUS_PASS_PURCHASE: 'Plus pass purchase',
  MAX_PASS_PURCHASE: 'Max pass purchase',
  PRO_REQUEST_RECEIVED: 'Pro request received',
  PLUS_REQUEST_RECEIVED: 'Plus request received',
  MAX_REQUEST_RECEIVED: 'Max request received',
  PRO_PASS_ACTIVATED: 'Pro pass activated',
  PLUS_PASS_ACTIVATED: 'Plus pass activated',
  MAX_PASS_ACTIVATED: 'Max pass activated',
  PLAN_RECEIPT: 'Payment receipt',
  COUPON_PASS_ACTIVATED: 'Coupon pass activated',
  PRO_REQUEST_REJECTED: 'Pro request rejected',
  PLUS_REQUEST_REJECTED: 'Plus request rejected',
  MAX_REQUEST_REJECTED: 'Max request rejected',
  PLAN_EXPIRY_REMINDER: 'Plan expiry reminder',
  PLAN_EXPIRED: 'Plan expired',
  AI_LIMIT_REACHED: 'AI credits limit reached',
  PASSWORD_CHANGED: 'Password changed',
  NEW_LOGIN: 'New sign-in alert',
  EXAMINER_APPROVED: 'Examiner approved',
  EXAMINER_DECLINED: 'Examiner declined',
  NEW_TEST_PUBLISHED: 'New test published',
  ANNOUNCEMENT_BROADCAST: 'Announcement',
  KOBAN_PURCHASE_APPROVED: 'Koban purchase approved',
  KOBAN_PURCHASE_REJECTED: 'Koban purchase rejected',
  KOBAN_PURCHASE_REQUEST: 'Koban purchase request',
  DAILY_CHECKIN: 'Daily check-in',
  DAILY_CLAIM: 'Daily check-in',
  MILESTONE_CLAIM: 'Milestone reward',
  REFERRAL_REWARD: 'Referral reward',
  REFERRAL_REWARD_CREDITED: 'Referral reward',
  ADMIN_GRANT: 'Admin grant',
  CAPTAIN_ALLOTMENT: 'Examiner allotment',
};

export function formatEmailEventLabel(code?: string | null): string {
  const raw = String(code || '').trim();
  if (!raw) return 'Wallet activity';
  const upperKey = raw.toUpperCase().replace(/[\s-]+/g, '_');
  if (EMAIL_EVENT_LABELS[upperKey]) {
    return EMAIL_EVENT_LABELS[upperKey];
  }
  const cleaned = raw.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Wallet activity';
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function verifyEmailBalanceSanity(params: {
  balanceBefore?: unknown;
  delta?: unknown;
  balanceAfter?: unknown;
  context?: string;
}): {
  valid: boolean;
  balanceBefore: number;
  delta: number;
  balanceAfter: number;
  error?: string;
} {
  const beforeNum = Number(params.balanceBefore);
  const deltaNum = Number(params.delta);
  const afterNum = Number(params.balanceAfter);

  if (
    params.balanceBefore === undefined ||
    params.balanceBefore === null ||
    params.balanceAfter === undefined ||
    params.balanceAfter === null ||
    !Number.isFinite(beforeNum) ||
    !Number.isFinite(deltaNum) ||
    !Number.isFinite(afterNum)
  ) {
    const err = `[EmailBalanceSanity] Missing or non-numeric balance figures (${params.context || 'unknown'}): balanceBefore=${String(
      params.balanceBefore
    )}, delta=${String(params.delta)}, balanceAfter=${String(params.balanceAfter)}`;
    console.error(err);
    return {
      valid: false,
      balanceBefore: 0,
      delta: Number.isFinite(deltaNum) ? Math.floor(deltaNum) : 0,
      balanceAfter: 0,
      error: err,
    };
  }

  const bBefore = Math.floor(beforeNum);
  const d = Math.floor(deltaNum);
  const bAfter = Math.floor(afterNum);

  if (bAfter !== bBefore + d) {
    const err = `[EmailBalanceSanity] Mismatch in ${params.context || 'email'}: balanceAfter (${bAfter}) !== balanceBefore (${bBefore}) + delta (${d})`;
    console.error(err);
    return {
      valid: false,
      balanceBefore: bBefore,
      delta: d,
      balanceAfter: bAfter,
      error: err,
    };
  }

  return {
    valid: true,
    balanceBefore: bBefore,
    delta: d,
    balanceAfter: bAfter,
  };
}

export function formatShortTxId(txId?: string | null): string {
  const clean = String(txId || '').trim();
  if (!clean) return 'N/A';
  if (clean.length <= 16) return clean;
  return `${clean.slice(0, 8)}…${clean.slice(-4)}`;
}

export function maskPaymentReference(ref?: string): string {
  const clean = String(ref || '').trim();
  if (!clean) return 'N/A';
  if (clean.length <= 4) return `***${clean}`;
  return `${'*'.repeat(Math.min(6, clean.length - 4))}${clean.slice(-4)}`;
}

export function formatDurationCompact(seconds?: number): string {
  const totalSec = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

interface UnifiedDetailRow {
  label: string;
  value: string;
  tone?: 'default' | 'gold' | 'green' | 'red' | 'muted';
  mono?: boolean;
}

function renderDetailTable(rows: UnifiedDetailRow[]): string {
  if (!rows.length) return '';
  const bodyRows = rows
    .map((row, idx) => {
      const borderTop = idx === 0 ? 'none' : '1px solid #e2e8f0';
      const valueColor =
        row.tone === 'gold'
          ? '#b45309'
          : row.tone === 'green'
            ? '#15803d'
            : row.tone === 'red'
              ? '#dc2626'
              : row.tone === 'muted'
                ? '#64748b'
                : '#0f172a';
      const fontFamily = row.mono ? MONO_STACK : FONT_STACK;
      return `
        <tr>
          <td align="left" valign="top" style="padding:10px 14px;border-top:${borderTop};font-family:${FONT_STACK};font-size:12px;color:#64748b;line-height:1.45;width:44%;">
            ${escapeEmailHtml(row.label)}
          </td>
          <td align="right" valign="top" style="padding:10px 14px;border-top:${borderTop};font-family:${fontFamily};font-size:13px;font-weight:${row.tone === 'muted' ? '500' : '700'};color:${valueColor};line-height:1.45;word-break:break-word;">
            ${escapeEmailHtml(row.value)}
          </td>
        </tr>`;
    })
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;border-collapse:separate;overflow:hidden;">
    ${bodyRows}
  </table>`;
}

function renderKobanHighlightBox(params: {
  label: string;
  amountText: string;
  subtext?: string;
  isNegative?: boolean;
}): string {
  const bg = params.isNegative ? '#fff1f2' : '#fffbeb';
  const border = params.isNegative ? '#fecdd3' : '#fde68a';
  const labelColor = params.isNegative ? '#e11d48' : '#b45309';
  const valueColor = params.isNegative ? '#be123c' : '#92400e';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${bg}" style="background-color:${bg};border:1px solid ${border};border-radius:12px;border-collapse:separate;">
    <tr>
      <td align="center" style="padding:18px 16px;">
        <div style="font-family:${FONT_STACK};font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:${labelColor};line-height:1.3;">
          ${escapeEmailHtml(params.label)}
        </div>
        <div style="margin-top:6px;font-family:${FONT_STACK};font-size:26px;font-weight:800;color:${valueColor};line-height:1.2;letter-spacing:-0.02em;">
          ${escapeEmailHtml(params.amountText)}
        </div>
        ${
          params.subtext
            ? `<div style="margin-top:6px;font-family:${FONT_STACK};font-size:12px;color:#475569;line-height:1.45;">${escapeEmailHtml(params.subtext)}</div>`
            : ''
        }
      </td>
    </tr>
  </table>`;
}

function renderAdminIdentityTiles(params: {
  name: string;
  email?: string;
  uid?: string;
  transactionId?: string;
}): string {
  const cleanEmail = sanitizeHeaderText(params.email || '');
  const tiles: InfoTileItem[] = [
    { label: 'STUDENT', valueHtml: escapeEmailHtml(params.name || 'Student') },
    {
      label: 'EMAIL',
      valueHtml:
        cleanEmail && cleanEmail.includes('@')
          ? `<a href="mailto:${escapeEmailHtml(cleanEmail)}" style="color:#2563eb;text-decoration:none;font-weight:700;">${escapeEmailHtml(cleanEmail)}</a>`
          : escapeEmailHtml(cleanEmail || 'Not linked'),
    },
  ];
  if (params.uid) {
    tiles.push({
      label: 'USER ID',
      valueHtml: `<span style="font-family:${MONO_STACK};font-size:12px;">${escapeEmailHtml(params.uid)}</span>`,
    });
  }
  if (params.transactionId) {
    tiles.push({
      label: 'REFERENCE',
      valueHtml: `<span style="font-family:${MONO_STACK};font-size:12px;">${escapeEmailHtml(formatShortTxId(params.transactionId))}</span>`,
    });
  }
  return renderInfoTileGrid(tiles);
}

// ─────────────────────────────────────────────────────────────────────────────
// 21. KOBAN FLOWS (STUDENT & ADMIN — UNIFIED TABLE DESIGN)
// ─────────────────────────────────────────────────────────────────────────────

export function buildKobanPurchaseRequestStudentEmail(params: {
  studentName: string;
  studentEmail?: string;
  requestId?: string;
  kobansAmount: number;
  pkrAmount: number;
  paymentMethod: string;
  transactionId: string;
  packageName?: string;
  createdAt?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const maskedRef = maskPaymentReference(params.transactionId);
  const timeStr = formatEmailPktDateTime(params.createdAt);
  const pkgLabel = params.packageName || `${params.kobansAmount.toLocaleString()} Kobans Pack`;
  const methodLabel = formatPaymentMethodLabel(params.paymentMethod);

  const subject = `We received your Koban request (${params.kobansAmount.toLocaleString()} Kobans) — Boardly`;
  const preheader = `Your payment verification (${maskedRef}) for ${params.kobansAmount.toLocaleString()} Kobans is under review.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Hi <strong style="color:#0f172a;">${escapeEmailHtml(params.studentName || 'Student')}</strong>, we received your payment details and our team is verifying your transfer. You will get an email confirmation as soon as your Kobans are credited.
    </p>
    ${renderKobanHighlightBox({
      label: pkgLabel,
      amountText: `${params.kobansAmount.toLocaleString()} Kobans`,
      subtext: `PKR ${params.pkrAmount.toLocaleString()} via ${methodLabel}`,
    })}
    <div style="margin-top:16px;">
      ${renderDetailTable([
        { label: 'Package', value: pkgLabel },
        { label: 'Kobans requested', value: `${params.kobansAmount.toLocaleString()} Kobans`, tone: 'gold' },
        { label: 'Amount paid', value: `PKR ${params.pkrAmount.toLocaleString()}` },
        { label: 'Payment method', value: methodLabel },
        { label: 'Payment reference', value: maskedRef, mono: true },
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('Check wallet status', `${appUrl}/dashboard/rewards`, '#d97706')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#d97706',
    headerGradient: 'linear-gradient(135deg,#f59e0b 0%,#b45309 100%)',
    pillText: 'KOBAN ORDER',
    pillColor: '#b45309',
    iconSymbol: '&#9733;',
    heading: 'Koban request received',
    subtitle: 'Your transfer is queued for verification.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    'We received your Koban purchase request — Boardly',
    '',
    `Hi ${params.studentName || 'Student'},`,
    'We received your payment verification request and our team is reviewing it.',
    '',
    `Package: ${pkgLabel}`,
    `Kobans Requested: ${params.kobansAmount.toLocaleString()} Kobans`,
    `Amount Paid: PKR ${params.pkrAmount.toLocaleString()}`,
    `Payment Method: ${methodLabel}`,
    `Payment Reference: ${maskedRef}`,
    `Time (PKT): ${timeStr}`,
    '',
    `Check your wallet: ${appUrl}/dashboard/rewards`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildKobanPurchaseRequestAdminEmail(params: {
  requestId?: string;
  studentUid: string;
  studentName: string;
  studentEmail: string;
  kobansAmount: number;
  pkrAmount: number;
  paymentMethod: string;
  transactionId: string;
  packageName?: string;
  note?: string;
  createdAt?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.createdAt);
  const pkgLabel = params.packageName || `${params.kobansAmount.toLocaleString()} Kobans Pack`;
  const eventLabel = formatEmailEventLabel('KOBAN_PURCHASE_REQUEST');
  const txId = params.transactionId || params.requestId || 'N/A';
  const methodLabel = formatPaymentMethodLabel(params.paymentMethod);
  const reviewUrl = `${appUrl}/admin/wallets/${encodeURIComponent(params.studentUid)}?tx=${encodeURIComponent(txId)}`;

  const subject = `${eventLabel}: +${params.kobansAmount.toLocaleString()} Kobans (PKR ${params.pkrAmount.toLocaleString()}) by ${params.studentName || 'Student'}`;
  const preheader = `${params.studentName} (${params.studentEmail}) submitted TRX ${params.transactionId} via ${methodLabel}.`;

  const bodyHtml = `
    ${renderAdminIdentityTiles({
      name: params.studentName || 'Student',
      email: params.studentEmail,
      uid: params.studentUid,
      transactionId: txId,
    })}
    <div style="margin-top:14px;">
      ${renderDetailTable([
        { label: 'Event type', value: eventLabel },
        { label: 'Package', value: pkgLabel },
        { label: 'Kobans requested', value: `+${params.kobansAmount.toLocaleString()} Kobans`, tone: 'gold' },
        { label: 'PKR amount', value: `PKR ${params.pkrAmount.toLocaleString()}` },
        { label: 'Payment method', value: methodLabel },
        { label: 'Full reference', value: params.transactionId, mono: true },
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('View this transaction', reviewUrl, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'ADMIN NOTICE',
    pillColor: '#1e2547',
    iconSymbol: '&#9733;',
    heading: `${eventLabel}: +${params.kobansAmount.toLocaleString()} Kobans`,
    subtitle: `Submitted by ${params.studentName || 'Student'} · ${timeStr}`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    `BOARDLY ADMIN — ${subject}`,
    '',
    `Student: ${params.studentName} (${params.studentEmail})`,
    `User ID: ${params.studentUid}`,
    `Event type: ${eventLabel}`,
    `Package: ${pkgLabel}`,
    `Kobans requested: +${params.kobansAmount.toLocaleString()} Kobans`,
    `PKR amount: PKR ${params.pkrAmount.toLocaleString()}`,
    `Payment method: ${methodLabel}`,
    `Transaction ID: ${txId}`,
    `Time (PKT): ${timeStr}`,
    '',
    `View this transaction: ${reviewUrl}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildKobanPurchaseApprovedStudentEmail(params: {
  requestId?: string;
  studentName: string;
  studentEmail?: string;
  kobansCredited?: number;
  approvedKobans?: number;
  kobansAmount?: number;
  balanceBefore?: number;
  newBalance: number;
  transactionId?: string;
  approvedAt?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.approvedAt);
  const maskedRef = maskPaymentReference(params.transactionId);
  const credited = Math.max(
    0,
    Math.floor(Number(params.kobansCredited ?? params.approvedKobans ?? params.kobansAmount) || 0)
  );
  const afterBal = Math.max(0, Math.floor(Number(params.newBalance) || 0));
  const beforeBal =
    typeof params.balanceBefore === 'number' && Number.isFinite(params.balanceBefore)
      ? Math.max(0, Math.floor(params.balanceBefore))
      : Math.max(0, afterBal - credited);

  const subject = `+${credited.toLocaleString()} Kobans added to your wallet — Boardly`;
  const preheader = `Your payment has been verified. Balance before: ${beforeBal.toLocaleString()} Kobans · New balance: ${afterBal.toLocaleString()} Kobans.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Great news, <strong style="color:#0f172a;">${escapeEmailHtml(params.studentName || 'Student')}</strong>! Your payment request has been verified and your Kobans are now ready to spend in the Boardly Store.
    </p>
    ${renderKobanHighlightBox({
      label: 'Kobans Credited',
      amountText: `+${credited.toLocaleString()} Kobans`,
      subtext: `Balance before: ${beforeBal.toLocaleString()} Kobans · New balance: ${afterBal.toLocaleString()} Kobans`,
    })}
    <div style="margin-top:16px;">
      ${renderDetailTable([
        { label: 'Status', value: 'Approved & Credited', tone: 'green' },
        { label: 'Kobans credited', value: `+${credited.toLocaleString()} Kobans`, tone: 'gold' },
        { label: 'Balance before', value: `${beforeBal.toLocaleString()} Kobans`, tone: 'muted' },
        { label: 'New balance', value: `${afterBal.toLocaleString()} Kobans`, tone: 'gold' },
        ...(params.transactionId ? [{ label: 'Payment reference', value: maskedRef, mono: true }] : []),
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('Visit Boardly Store', `${appUrl}/store`, '#15803d')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#16a34a',
    headerGradient: 'linear-gradient(135deg,#22c55e 0%,#15803d 100%)',
    pillText: 'APPROVED',
    pillColor: '#15803d',
    iconSymbol: '&#10003;',
    heading: `+${credited.toLocaleString()} Kobans credited`,
    subtitle: 'Your wallet balance has been updated.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    `+${credited.toLocaleString()} Kobans Added to Your Wallet — Boardly`,
    '',
    `Hi ${params.studentName || 'Student'},`,
    'Your Koban purchase request has been approved.',
    '',
    `Kobans Credited: +${credited.toLocaleString()} Kobans`,
    `Balance Before: ${beforeBal.toLocaleString()} Kobans`,
    `New Balance: ${afterBal.toLocaleString()} Kobans`,
    ...(params.transactionId ? [`Payment Reference: ${maskedRef}`] : []),
    `Time (PKT): ${timeStr}`,
    '',
    `Visit Boardly Store: ${appUrl}/store`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildKobanPurchaseRejectedStudentEmail(params: {
  studentName: string;
  studentEmail?: string;
  requestedKobans: number;
  transactionId?: string;
  reason: string;
  rejectedAt?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.rejectedAt);
  const maskedRef = maskPaymentReference(params.transactionId);
  const reasonText = params.reason || 'Transaction ID could not be verified on mobile banking portal.';

  const subject = 'Update on your Koban purchase request — Boardly';
  const preheader = `We could not verify payment reference ${maskedRef}. See details and next steps inside.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Hi <strong style="color:#0f172a;">${escapeEmailHtml(params.studentName || 'Student')}</strong>, our team reviewed your Koban purchase request (<span style="font-family:${MONO_STACK};">${escapeEmailHtml(maskedRef)}</span>) but could not verify the transfer.
    </p>
    ${renderAlertBox({
      label: 'REASON',
      bodyHtml: escapeEmailMultiline(reasonText),
      bgColor: '#fef2f2',
      labelColor: '#dc2626',
      textColor: '#1e293b',
    })}
    <div style="margin-top:14px;">
      ${renderDetailTable([
        { label: 'Requested amount', value: `${params.requestedKobans.toLocaleString()} Kobans` },
        { label: 'Payment reference', value: maskedRef, mono: true },
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <p style="margin:14px 0 0 0;font-family:${FONT_STACK};font-size:13px;line-height:1.6;color:#475569;">
      Please double-check your ${escapeEmailHtml(PAYMENT_METHODS_PAIR_LABEL)} or bank Transaction ID (TRX) and submit a corrected request, or write to <a href="mailto:${SUPPORT_EMAIL}" style="color:#dc2626;text-decoration:none;font-weight:700;">${SUPPORT_EMAIL}</a> with your screenshot.
    </p>
    <div style="margin-top:18px;">
      ${renderPillButton('Submit corrected request', `${appUrl}/dashboard/rewards`, '#dc2626')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#dc2626',
    headerGradient: 'linear-gradient(135deg,#ef4444 0%,#b91c1c 100%)',
    pillText: 'PAYMENT UPDATE',
    pillColor: '#dc2626',
    iconSymbol: '&#33;',
    heading: 'We could not verify your request',
    subtitle: 'Review the reason below and resubmit with the exact reference.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    'Update on your Koban purchase request — Boardly',
    '',
    `Hi ${params.studentName || 'Student'},`,
    `We could not verify your request for ${params.requestedKobans.toLocaleString()} Kobans (Ref: ${maskedRef}).`,
    `Reason: ${reasonText}`,
    `Time (PKT): ${timeStr}`,
    '',
    `Submit a corrected request: ${appUrl}/dashboard/rewards`,
    `Questions? Write to ${SUPPORT_EMAIL}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildKobanPurchaseDecisionAdminCopyEmail(params: {
  decision: 'approved' | 'rejected';
  adminEmail: string;
  studentUid?: string;
  studentName: string;
  studentEmail?: string;
  kobansAmount: number;
  balanceBefore?: number;
  newBalance?: number;
  transactionId?: string;
  ledgerId?: string;
  reason?: string;
  decidedAt?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.decidedAt);
  const isApproved = params.decision === 'approved';
  const eventCode = isApproved ? 'KOBAN_PURCHASE_APPROVED' : 'KOBAN_PURCHASE_REJECTED';
  const eventLabel = formatEmailEventLabel(eventCode);
  const amount = Math.max(0, Math.floor(Number(params.kobansAmount) || 0));
  const hasNewBal = typeof params.newBalance === 'number' && Number.isFinite(params.newBalance);
  const afterBal = hasNewBal ? Math.max(0, Math.floor(params.newBalance!)) : undefined;
  const beforeBal =
    typeof params.balanceBefore === 'number' && Number.isFinite(params.balanceBefore)
      ? Math.max(0, Math.floor(params.balanceBefore))
      : afterBal !== undefined && isApproved
        ? Math.max(0, afterBal - amount)
        : undefined;

  const txId = params.ledgerId || params.transactionId || 'N/A';
  const uidForUrl = params.studentUid || 'search';
  const txUrl = `${appUrl}/admin/wallets/${encodeURIComponent(uidForUrl)}?tx=${encodeURIComponent(txId)}`;

  const subject = isApproved
    ? `${eventLabel}: +${amount.toLocaleString()} Kobans by ${params.studentName || 'Student'}`
    : `${eventLabel}: ${amount.toLocaleString()} Kobans by ${params.studentName || 'Student'}`;
  const preheader = `${eventLabel} (${isApproved ? '+' : ''}${amount.toLocaleString()} Kobans) for ${params.studentName}${
    afterBal !== undefined ? ` · New balance: ${afterBal.toLocaleString()} Kobans` : ''
  }.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Processed by administrator <strong style="color:#0f172a;">${escapeEmailHtml(params.adminEmail)}</strong>.
    </p>
    ${renderAdminIdentityTiles({
      name: params.studentName || 'Student',
      email: params.studentEmail,
      uid: params.studentUid,
      transactionId: txId,
    })}
    <div style="margin-top:14px;">
      ${renderDetailTable([
        { label: 'Event type', value: eventLabel },
        ...(beforeBal !== undefined
          ? [{ label: 'Balance before', value: `${beforeBal.toLocaleString()} Kobans`, tone: 'muted' as const }]
          : []),
        {
          label: isApproved ? 'Kobans received' : 'Requested amount',
          value: `${isApproved ? '+' : ''}${amount.toLocaleString()} Kobans`,
          tone: isApproved ? 'gold' : 'red',
        },
        ...(afterBal !== undefined
          ? [{ label: 'New balance', value: `${afterBal.toLocaleString()} Kobans`, tone: 'gold' as const }]
          : []),
        { label: 'Action by', value: params.adminEmail, mono: true },
        ...(params.reason ? [{ label: 'Rejection reason', value: params.reason }] : []),
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('View this transaction', txUrl, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'ADMIN NOTICE',
    pillColor: '#1e2547',
    iconSymbol: isApproved ? '&#10003;' : '&#33;',
    heading: `${eventLabel} · ${params.studentName || 'Student'}`,
    subtitle: `Action recorded · ${timeStr}`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    `BOARDLY ADMIN — ${subject}`,
    '',
    `Student: ${params.studentName} (${params.studentEmail || 'N/A'})`,
    ...(params.studentUid ? [`User ID: ${params.studentUid}`] : []),
    `Event type: ${eventLabel}`,
    ...(beforeBal !== undefined ? [`Balance before: ${beforeBal.toLocaleString()} Kobans`] : []),
    `${isApproved ? 'Kobans received' : 'Requested amount'}: ${isApproved ? '+' : ''}${amount.toLocaleString()} Kobans`,
    ...(afterBal !== undefined ? [`New balance: ${afterBal.toLocaleString()} Kobans`] : []),
    `Transaction ID: ${txId}`,
    `Action by: ${params.adminEmail}`,
    ...(params.reason ? [`Reason: ${params.reason}`] : []),
    `Time (PKT): ${timeStr}`,
    '',
    `View this transaction: ${txUrl}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildKobanReceiptStudentEmail(params: {
  studentName: string;
  studentEmail?: string;
  deltaAmount?: number;
  amount?: number;
  balanceBefore?: number;
  newBalance: number;
  reason: string;
  subType?: KobanReceiptSubType;
  eventType?: KobanReceiptSubType;
  itemName?: string;
  itemNames?: string[];
  items?: KobanReceiptLineItem[];
  transactionId?: string;
  timestamp?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const rawDelta = Number(params.deltaAmount ?? params.amount ?? 0);
  const subTypeVal = (params.subType || params.eventType || 'store_purchase') as KobanReceiptSubType;
  const isPositive = rawDelta >= 0;
  const absAmount = Math.abs(Math.floor(rawDelta));
  const afterBal = Math.max(0, Math.floor(Number(params.newBalance) || 0));
  const beforeBal =
    typeof params.balanceBefore === 'number' && Number.isFinite(params.balanceBefore)
      ? Math.max(0, Math.floor(params.balanceBefore))
      : Math.max(0, afterBal - Math.floor(rawDelta));

  const amountSignText = isPositive
    ? `+${absAmount.toLocaleString()} Kobans received`
    : `-${absAmount.toLocaleString()} Kobans spent`;
  const timeStr = formatEmailPktDateTime(params.timestamp);
  const isSmallOptional =
    subTypeVal === 'daily_claim' ||
    subTypeVal === 'daily_checkin' ||
    subTypeVal === 'milestone_claim';

  const lineItems = Array.isArray(params.items)
    ? params.items.filter((it) => it && typeof it.name === 'string')
    : [];

  const subject = `${amountSignText} (${params.reason}) — Boardly`;
  const preheader = `${amountSignText} · Balance before: ${beforeBal.toLocaleString()} Kobans · New balance: ${afterBal.toLocaleString()} Kobans.`;

  const itemizedTableHtml =
    lineItems.length > 0
      ? `<div style="margin-top:16px;">
          <div style="font-family:${FONT_STACK};font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;margin-bottom:8px;">
            Itemized Store Receipt (${lineItems.length} ${lineItems.length === 1 ? 'Item' : 'Items'})
          </div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;border-collapse:separate;overflow:hidden;">
            <tr bgcolor="#f8fafc" style="background-color:#f8fafc;">
              <th align="left" style="padding:9px 14px;font-family:${FONT_STACK};font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;">Item</th>
              <th align="right" style="padding:9px 14px;font-family:${FONT_STACK};font-size:11px;font-weight:700;text-transform:uppercase;color:#64748b;border-bottom:1px solid #e2e8f0;">Price</th>
            </tr>
            ${lineItems
              .map(
                (it) => `
              <tr>
                <td style="padding:10px 14px;border-bottom:1px solid #f1f5f9;font-family:${FONT_STACK};font-size:13px;font-weight:600;color:#0f172a;">
                  ${escapeEmailHtml(it.name)}
                  ${
                    it.category
                      ? `<div style="font-size:11px;color:#64748b;font-weight:400;margin-top:2px;">${escapeEmailHtml(it.category)}</div>`
                      : ''
                  }
                </td>
                <td align="right" style="padding:10px 14px;border-bottom:1px solid #f1f5f9;font-family:${MONO_STACK};font-size:13px;font-weight:700;color:#b45309;white-space:nowrap;">
                  ${Math.max(0, Math.floor(Number(it.priceKobans) || 0)).toLocaleString()} Kobans
                </td>
              </tr>`
              )
              .join('')}
            <tr bgcolor="#fff1f2" style="background-color:#fff1f2;">
              <td style="padding:10px 14px;font-family:${FONT_STACK};font-size:13px;font-weight:800;color:#0f172a;">Total Spent</td>
              <td align="right" style="padding:10px 14px;font-family:${MONO_STACK};font-size:13px;font-weight:800;color:#be123c;white-space:nowrap;">
                -${absAmount.toLocaleString()} Kobans
              </td>
            </tr>
          </table>
        </div>`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Hi <strong style="color:#0f172a;">${escapeEmailHtml(params.studentName || 'Student')}</strong>, here is your Boardly Koban wallet receipt.
    </p>
    ${renderKobanHighlightBox({
      label: formatEmailEventLabel(subTypeVal),
      amountText: isPositive ? `+${absAmount.toLocaleString()} Kobans` : `-${absAmount.toLocaleString()} Kobans`,
      subtext: `Balance before: ${beforeBal.toLocaleString()} Kobans · New balance: ${afterBal.toLocaleString()} Kobans`,
      isNegative: !isPositive,
    })}
    ${itemizedTableHtml}
    <div style="margin-top:16px;">
      ${renderDetailTable([
        { label: 'Event type', value: formatEmailEventLabel(subTypeVal) },
        { label: 'Activity', value: params.reason },
        ...(params.itemName && lineItems.length === 0 ? [{ label: 'Item', value: params.itemName }] : []),
        {
          label: isPositive ? 'Kobans received' : 'Kobans spent',
          value: `${isPositive ? '+' : '-'}${absAmount.toLocaleString()} Kobans`,
          tone: isPositive ? 'gold' : 'red',
        },
        { label: 'Balance before', value: `${beforeBal.toLocaleString()} Kobans`, tone: 'muted' },
        { label: 'New balance', value: `${afterBal.toLocaleString()} Kobans`, tone: 'gold' },
        ...(params.transactionId
          ? [{ label: 'Transaction ID', value: formatShortTxId(params.transactionId), mono: true }]
          : []),
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton(
        subTypeVal === 'store_purchase' ? 'View cosmetics in Store' : 'Open Student Rewards',
        subTypeVal === 'store_purchase' ? `${appUrl}/store` : `${appUrl}/dashboard/rewards`,
        isPositive ? '#b45309' : '#e11d48'
      )}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: isPositive ? '#d97706' : '#e11d48',
    headerGradient: isPositive
      ? 'linear-gradient(135deg,#f59e0b 0%,#b45309 100%)'
      : 'linear-gradient(135deg,#ff5e5b 0%,#e11d48 100%)',
    pillText: isPositive ? 'KOBANS CREDITED' : 'KOBANS SPENT',
    pillColor: isPositive ? '#b45309' : '#e11d48',
    iconSymbol: '&#9733;',
    heading: amountSignText,
    subtitle: params.reason,
    bodyHtml,
    recipientEmail: params.studentEmail,
    marketing: isSmallOptional,
    appUrl,
  });

  const itemizedTextLines =
    lineItems.length > 0
      ? [
          '',
          'ITEMIZED RECEIPT:',
          ...lineItems.map(
            (it) =>
              `- ${it.name}${it.category ? ` (${it.category})` : ''}: ${Math.max(
                0,
                Math.floor(Number(it.priceKobans) || 0)
              ).toLocaleString()} Kobans`
          ),
          `Total Spent: -${absAmount.toLocaleString()} Kobans`,
        ]
      : [];

  const text = [
    `BOARDLY WALLET RECEIPT — ${amountSignText}`,
    '',
    `Hi ${params.studentName || 'Student'},`,
    `Event: ${formatEmailEventLabel(subTypeVal)}`,
    `Reason: ${params.reason}`,
    ...itemizedTextLines,
    `${isPositive ? 'Kobans received' : 'Kobans spent'}: ${isPositive ? '+' : '-'}${absAmount.toLocaleString()} Kobans`,
    `Balance before: ${beforeBal.toLocaleString()} Kobans`,
    `New balance: ${afterBal.toLocaleString()} Kobans`,
    ...(params.transactionId ? [`Transaction ID: ${formatShortTxId(params.transactionId)}`] : []),
    `Time (PKT): ${timeStr}`,
    '',
    `View wallet: ${appUrl}/dashboard/rewards`,
  ].join('\n');

  return {
    subject: sanitizeHeaderText(subject),
    preheader,
    html,
    text,
    isOptional: isSmallOptional,
    optionalCategory: isSmallOptional ? 'smallKobanReceipts' : undefined,
  };
}

export function buildKobanActivityAdminAlertEmail(params: {
  studentName: string;
  studentEmail?: string;
  studentUid: string;
  deltaAmount?: number;
  amount?: number;
  balanceBefore?: number;
  newBalance: number;
  reason: string;
  subType?: KobanReceiptSubType;
  eventType?: KobanReceiptSubType;
  itemName?: string;
  itemNames?: string[];
  items?: KobanReceiptLineItem[];
  transactionId?: string;
  adminEmail?: string;
  timestamp?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const rawDelta = Number(params.deltaAmount ?? params.amount ?? 0);
  const subTypeVal = (params.subType || params.eventType || 'store_purchase') as KobanReceiptSubType;
  const isPositive = rawDelta >= 0;
  const absAmount = Math.abs(Math.floor(rawDelta));
  const afterBal = Math.max(0, Math.floor(Number(params.newBalance) || 0));
  const beforeBal =
    typeof params.balanceBefore === 'number' && Number.isFinite(params.balanceBefore)
      ? Math.max(0, Math.floor(params.balanceBefore))
      : Math.max(0, afterBal - Math.floor(rawDelta));

  const timeStr = formatEmailPktDateTime(params.timestamp);
  const eventLabel = formatEmailEventLabel(subTypeVal);
  const lineItems = Array.isArray(params.items)
    ? params.items.filter((it) => it && typeof it.name === 'string')
    : [];
  const itemsSummary =
    lineItems.length > 0
      ? lineItems
          .map((it) => `${it.name} (${Math.max(0, Math.floor(Number(it.priceKobans) || 0)).toLocaleString()} Kobans)`)
          .join(', ')
      : undefined;
  const primaryItemLabel =
    lineItems.length === 1
      ? lineItems[0].name
      : lineItems.length > 1
        ? `${lineItems[0].name} +${lineItems.length - 1} more`
        : params.itemName ||
          (Array.isArray(params.itemNames) && params.itemNames[0]) ||
          params.reason.replace(/^Store Purchase:\s*/i, '').trim() ||
          eventLabel;

  const signedKobansText = `${isPositive ? '+' : '-'}${absAmount.toLocaleString()} Kobans`;
  const studentDisplay = params.studentName || params.studentEmail || params.studentUid || 'Student';
  const txId = params.transactionId || `${subTypeVal}_${Date.now()}`;
  const txUrl = `${appUrl}/admin/wallets/${encodeURIComponent(params.studentUid)}?tx=${encodeURIComponent(txId)}`;

  const subject = `${eventLabel}: ${primaryItemLabel} (${signedKobansText}) by ${studentDisplay}`;
  const preheader = `${eventLabel} by ${studentDisplay}: ${signedKobansText}. Balance before: ${beforeBal.toLocaleString()} Kobans -> New balance: ${afterBal.toLocaleString()} Kobans.`;

  const bodyHtml = `
    ${renderAdminIdentityTiles({
      name: studentDisplay,
      email: params.studentEmail,
      uid: params.studentUid,
      transactionId: txId,
    })}
    <div style="margin-top:14px;">
      ${renderDetailTable([
        { label: 'Event type', value: eventLabel },
        { label: 'Description', value: params.reason },
        ...(itemsSummary ? [{ label: `Items (${lineItems.length})`, value: itemsSummary }] : []),
        { label: 'Balance before', value: `${beforeBal.toLocaleString()} Kobans`, tone: 'muted' },
        {
          label: isPositive ? 'Kobans received' : 'Kobans spent',
          value: signedKobansText,
          tone: isPositive ? 'gold' : 'red',
        },
        { label: 'New balance', value: `${afterBal.toLocaleString()} Kobans`, tone: 'gold' },
        ...(params.adminEmail ? [{ label: 'Performed by admin', value: params.adminEmail, mono: true }] : []),
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('View this transaction', txUrl, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'ADMIN ALERT',
    pillColor: '#1e2547',
    iconSymbol: '&#9733;',
    heading: `${eventLabel}: ${primaryItemLabel}`,
    subtitle: `${studentDisplay} · ${signedKobansText}`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    `BOARDLY ADMIN — ${subject}`,
    '',
    `Student: ${studentDisplay} (${params.studentEmail || 'N/A'})`,
    `User ID: ${params.studentUid}`,
    `Event type: ${eventLabel}`,
    `Description: ${params.reason}`,
    ...(itemsSummary ? [`Items: ${itemsSummary}`] : []),
    `Balance before: ${beforeBal.toLocaleString()} Kobans`,
    `${isPositive ? 'Kobans received' : 'Kobans spent'}: ${signedKobansText}`,
    `New balance: ${afterBal.toLocaleString()} Kobans`,
    `Transaction ID: ${formatShortTxId(txId)}`,
    ...(params.adminEmail ? [`Performed by admin: ${params.adminEmail}`] : []),
    `Time (PKT): ${timeStr}`,
    '',
    `View this transaction: ${txUrl}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 22. TEST STARTED, TEST COMPLETED & DAILY ADMIN DIGEST (UNIFIED TABLE DESIGN)
// ─────────────────────────────────────────────────────────────────────────────

export function buildTestStartedStudentEmail(params: {
  studentName: string;
  studentEmail?: string;
  attemptId: string;
  testName: string;
  universityPattern: string;
  subjectScope: string;
  totalQuestions: number;
  durationMinutes?: number;
  startedAt?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.startedAt);
  const resumeUrl = `${appUrl}/test/${encodeURIComponent(params.attemptId)}`;
  const subject = `Test started: ${params.testName} — Boardly`;
  const preheader = `You started ${params.testName} (${params.totalQuestions} MCQs · ${params.universityPattern}). Good luck!`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Hi <strong style="color:#0f172a;">${escapeEmailHtml(params.studentName || 'Student')}</strong>, your test session is active. Stay focused and give it your best effort.
    </p>
    ${renderDetailTable([
      { label: 'Test name', value: params.testName },
      { label: 'University / Pattern', value: params.universityPattern || 'Standard Drill' },
      { label: 'Subject scope', value: params.subjectScope || 'General' },
      { label: 'Total questions', value: `${params.totalQuestions} MCQs` },
      ...(params.durationMinutes ? [{ label: 'Time limit', value: `${params.durationMinutes} minutes` }] : []),
      { label: 'Time (PKT)', value: timeStr },
    ])}
    <div style="margin-top:18px;">
      ${renderPillButton('Resume test session', resumeUrl, '#4f46e5')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#4f46e5',
    headerGradient: 'linear-gradient(135deg,#6366f1 0%,#4338ca 100%)',
    pillText: 'TEST IN PROGRESS',
    pillColor: '#4338ca',
    iconSymbol: '&#9998;',
    heading: `Test started: ${params.testName}`,
    subtitle: `${params.totalQuestions} MCQs · ${params.universityPattern || 'Standard Drill'}`,
    bodyHtml,
    recipientEmail: params.studentEmail,
    marketing: true,
    appUrl,
  });

  const text = [
    `Test Started: ${params.testName} — Boardly`,
    `Pattern: ${params.universityPattern}`,
    `Subject Scope: ${params.subjectScope}`,
    `Questions: ${params.totalQuestions} MCQs`,
    `Time (PKT): ${timeStr}`,
    `Resume Test: ${resumeUrl}`,
  ].join('\n');

  return {
    subject: sanitizeHeaderText(subject),
    preheader,
    html,
    text,
    isOptional: true,
    optionalCategory: 'testStarted',
  };
}

export function buildTestCompletedStudentEmail(params: {
  studentName: string;
  studentEmail?: string;
  attemptId: string;
  testName: string;
  universityPattern: string;
  subjectScope: string;
  completedAt?: Date | string | number;
  durationSeconds: number;
  totalQuestions: number;
  attempted: number;
  correct: number;
  wrong: number;
  score: number;
  maxMarks?: number;
  percentage: number;
  subjectBreakdown?: SubjectBreakdownRow[];
  reviewPath?: string;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.completedAt);
  const durationStr = formatDurationCompact(params.durationSeconds);
  const maxMarks = params.maxMarks && params.maxMarks > 0 ? params.maxMarks : params.totalQuestions;
  const passed = params.percentage >= 60;
  const statusLine = passed
    ? 'PASS — Strong performance! Keep building momentum.'
    : 'NEEDS PRACTICE — Review your mistakes below to boost your accuracy.';

  const subject = `Test Result: ${params.testName} (${params.percentage}%) — Boardly`;
  const preheader = `Score: ${params.score}/${maxMarks} (${params.percentage}%) · ${params.correct} Correct, ${params.wrong} Wrong.`;

  const breakdownRows =
    params.subjectBreakdown && params.subjectBreakdown.length > 0
      ? params.subjectBreakdown
      : [
          {
            subject: params.subjectScope || 'Overall',
            total: params.totalQuestions,
            attempted: params.attempted,
            correct: params.correct,
            wrong: params.wrong,
            accuracyPercent: params.percentage,
          },
        ];

  const reviewLink = params.reviewPath
    ? `${appUrl}${params.reviewPath.startsWith('/') ? '' : '/'}${params.reviewPath}`
    : `${appUrl}/test/${encodeURIComponent(params.attemptId)}/result`;

  const breakdownTableHtml = `
    <div style="margin-top:16px;">
      <div style="font-family:${FONT_STACK};font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;margin-bottom:8px;">
        Per-Subject Breakdown
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;border-collapse:separate;overflow:hidden;">
        <tr bgcolor="#f8fafc" style="background-color:#f8fafc;">
          <th align="left" style="padding:9px 12px;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Subject</th>
          <th align="center" style="padding:9px 8px;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Correct</th>
          <th align="center" style="padding:9px 8px;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Wrong</th>
          <th align="right" style="padding:9px 12px;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;border-bottom:1px solid #e2e8f0;">Accuracy</th>
        </tr>
        ${breakdownRows
          .map(
            (row) => `
          <tr>
            <td align="left" style="padding:10px 12px;border-top:1px solid #f1f5f9;font-family:${FONT_STACK};font-size:12px;font-weight:600;color:#0f172a;">
              ${escapeEmailHtml(row.subject)} <span style="color:#64748b;font-weight:400;">(${row.attempted}/${row.total})</span>
            </td>
            <td align="center" style="padding:10px 8px;border-top:1px solid #f1f5f9;font-family:${MONO_STACK};font-size:12px;font-weight:700;color:#15803d;">
              ${row.correct}
            </td>
            <td align="center" style="padding:10px 8px;border-top:1px solid #f1f5f9;font-family:${MONO_STACK};font-size:12px;font-weight:700;color:#dc2626;">
              ${row.wrong}
            </td>
            <td align="right" style="padding:10px 12px;border-top:1px solid #f1f5f9;font-family:${MONO_STACK};font-size:12px;font-weight:700;color:${
              row.accuracyPercent >= 60 ? '#15803d' : '#b45309'
            };">
              ${row.accuracyPercent}%
            </td>
          </tr>`
          )
          .join('')}
      </table>
    </div>
  `;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Hi <strong style="color:#0f172a;">${escapeEmailHtml(params.studentName || 'Student')}</strong>, your official test report is ready.
    </p>
    ${renderAlertBox({
      label: passed ? 'RESULT: PASS' : 'RESULT: NEEDS PRACTICE',
      bodyHtml: escapeEmailHtml(statusLine),
      bgColor: passed ? '#f0fdf4' : '#fffbeb',
      labelColor: passed ? '#15803d' : '#b45309',
      textColor: '#0f172a',
    })}
    <div style="margin-top:14px;">
      ${renderDetailTable([
        { label: 'Test name', value: params.testName },
        { label: 'University / Pattern', value: params.universityPattern || 'Standard Drill' },
        { label: 'Subject scope', value: params.subjectScope || 'All Subjects' },
        { label: 'Score', value: `${params.score} / ${maxMarks} (${params.percentage}%)`, tone: passed ? 'green' : 'gold', mono: true },
        { label: 'Correct / Wrong', value: `${params.correct} Correct · ${params.wrong} Wrong`, mono: true },
        { label: 'Attempted', value: `${params.attempted} / ${params.totalQuestions}`, mono: true },
        { label: 'Duration used', value: durationStr },
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    ${breakdownTableHtml}
    <div style="margin-top:18px;">
      ${renderPillButton('View full review', reviewLink, passed ? '#15803d' : '#b45309')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: passed ? '#16a34a' : '#d97706',
    headerGradient: passed
      ? 'linear-gradient(135deg,#22c55e 0%,#15803d 100%)'
      : 'linear-gradient(135deg,#f59e0b 0%,#b45309 100%)',
    pillText: passed ? 'PASS' : 'TEST RESULT',
    pillColor: passed ? '#15803d' : '#b45309',
    iconSymbol: passed ? '&#10003;' : '&#9998;',
    heading: `${params.testName} — ${params.percentage}%`,
    subtitle: `Score ${params.score}/${maxMarks} · ${params.correct} correct, ${params.wrong} wrong`,
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    `BOARDLY TEST RESULT — ${params.testName}`,
    '',
    `Student: ${params.studentName || 'Student'}`,
    `Verdict: ${statusLine}`,
    `University / Pattern: ${params.universityPattern || 'Standard Drill'}`,
    `Subject Scope: ${params.subjectScope || 'All Subjects'}`,
    `Time (PKT): ${timeStr}`,
    `Duration Used: ${durationStr}`,
    `Total Questions: ${params.totalQuestions}`,
    `Attempted: ${params.attempted}`,
    `Correct: ${params.correct} | Wrong: ${params.wrong}`,
    `Score: ${params.score} / ${maxMarks} (${params.percentage}%)`,
    '',
    'Per-Subject Breakdown:',
    ...breakdownRows.map(
      (r) => `- ${r.subject}: ${r.correct} correct, ${r.wrong} wrong (${r.attempted}/${r.total} attempted) — ${r.accuracyPercent}%`
    ),
    '',
    `View full review: ${reviewLink}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildDailyAdminDigestEmail(params: {
  pktDateLabel: string;
  testsTakenCount: number;
  topScorers: Array<{ studentName: string; testName: string; percentage: number; scoreText: string }>;
  totalKobansEarned: number;
  totalKobansSpent: number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime();
  const subject = `Daily digest (${params.pktDateLabel}): ${params.testsTakenCount} tests · +${params.totalKobansEarned.toLocaleString()} / -${params.totalKobansSpent.toLocaleString()} Kobans`;
  const preheader = `00:00 PKT Summary: ${params.testsTakenCount} tests completed, +${params.totalKobansEarned.toLocaleString()} Kobans received, -${params.totalKobansSpent.toLocaleString()} Kobans spent.`;

  const topScorersHtml =
    params.topScorers.length > 0
      ? `<div style="margin-top:16px;">
          <div style="font-family:${FONT_STACK};font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;margin-bottom:8px;">
            Top Scorers (${escapeEmailHtml(params.pktDateLabel)})
          </div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;border-collapse:separate;overflow:hidden;">
            ${params.topScorers
              .slice(0, 5)
              .map(
                (s, idx) => `
              <tr>
                <td style="padding:10px 14px;border-top:${idx === 0 ? 'none' : '1px solid #f1f5f9'};font-family:${FONT_STACK};font-size:13px;color:#0f172a;">
                  <strong>#${idx + 1} ${escapeEmailHtml(s.studentName)}</strong> · <span style="color:#64748b;">${escapeEmailHtml(s.testName)}</span>
                </td>
                <td align="right" style="padding:10px 14px;border-top:${idx === 0 ? 'none' : '1px solid #f1f5f9'};font-family:${MONO_STACK};font-size:13px;font-weight:700;color:#b45309;white-space:nowrap;">
                  ${escapeEmailHtml(s.scoreText)} (${s.percentage}%)
                </td>
              </tr>`
              )
              .join('')}
          </table>
        </div>`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Automated 24-hour activity digest across entrance tests and the Kobans economy.
    </p>
    ${renderDetailTable([
      { label: 'Date window (PKT)', value: params.pktDateLabel },
      { label: 'Total tests taken', value: String(params.testsTakenCount), mono: true },
      { label: 'Kobans received (total)', value: `+${params.totalKobansEarned.toLocaleString()} Kobans`, tone: 'gold' },
      { label: 'Kobans spent (total)', value: `-${params.totalKobansSpent.toLocaleString()} Kobans`, tone: 'red' },
      { label: 'Generated (PKT)', value: timeStr },
    ])}
    ${topScorersHtml}
    <div style="margin-top:18px;">
      ${renderPillButton('Open Admin Portal', `${appUrl}/admin`, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'DAILY DIGEST',
    pillColor: '#1e2547',
    iconSymbol: '&#128202;',
    heading: `Boardly Daily Summary · ${params.pktDateLabel}`,
    subtitle: `${params.testsTakenCount} tests recorded`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    `BOARDLY 00:00 PKT DAILY ADMIN DIGEST (${params.pktDateLabel})`,
    `Tests Taken: ${params.testsTakenCount}`,
    `Kobans Received: +${params.totalKobansEarned.toLocaleString()} Kobans`,
    `Kobans Spent: -${params.totalKobansSpent.toLocaleString()} Kobans`,
    `Time (PKT): ${timeStr}`,
    '',
    'Top Scorers:',
    ...(params.topScorers.length > 0
      ? params.topScorers.map((s, i) => `#${i + 1} ${s.studentName} — ${s.testName}: ${s.scoreText} (${s.percentage}%)`)
      : ['No tests recorded in this window.']),
    '',
    `Admin Portal: ${appUrl}/admin`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 23. APPLICATIONS, REFERRALS & ADMIN DIAGNOSTIC (UNIFIED TABLE DESIGN)
// ─────────────────────────────────────────────────────────────────────────────

export function buildApplicationSubmittedApplicantEmail(params: {
  applicantName: string;
  studentEmail?: string;
  programName: string;
  institution?: string;
  city?: string;
  submittedAt?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.submittedAt);
  const subject = `Application received: ${params.programName} — Boardly`;
  const preheader = `We received your ${params.programName} application and will email you as soon as our review board decides.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      Thank you, <strong style="color:#0f172a;">${escapeEmailHtml(params.applicantName || 'Student')}</strong>! Your application has been logged with our review board. You will receive an email as soon as an administrator reviews your submission.
    </p>
    ${renderDetailTable([
      { label: 'Program / Form', value: params.programName },
      { label: 'Applicant', value: params.applicantName || 'Student' },
      ...(params.institution ? [{ label: 'Institution / Campus', value: params.institution }] : []),
      ...(params.city ? [{ label: 'City', value: params.city }] : []),
      { label: 'Status', value: 'Pending Admin Review', tone: 'gold' },
      { label: 'Time (PKT)', value: timeStr },
    ])}
    <div style="margin-top:18px;">
      ${renderPillButton('Return to dashboard', `${appUrl}/dashboard`, '#4f46e5')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#4f46e5',
    headerGradient: 'linear-gradient(135deg,#6366f1 0%,#4338ca 100%)',
    pillText: 'APPLICATION',
    pillColor: '#4338ca',
    iconSymbol: '&#9993;',
    heading: `We received your ${params.programName} application`,
    subtitle: 'Our review board will follow up by email.',
    bodyHtml,
    recipientEmail: params.studentEmail,
    appUrl,
  });

  const text = [
    `Application Received (${params.programName}) — Boardly`,
    '',
    `Hi ${params.applicantName || 'Student'},`,
    `We received your application for ${params.programName}.`,
    ...(params.institution ? [`Institution: ${params.institution}`] : []),
    ...(params.city ? [`City: ${params.city}`] : []),
    'Status: Pending Admin Review',
    `Time (PKT): ${timeStr}`,
    '',
    `Dashboard: ${appUrl}/dashboard`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildApplicationSubmittedAdminEmail(params: {
  applicationId: string;
  applicantUid?: string;
  programName: string;
  applicantName: string;
  applicantEmail: string;
  applicantPhone?: string;
  institution?: string;
  city?: string;
  statement?: string;
  submittedAt?: Date | string | number;
  reviewPath?: string;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.submittedAt);
  const reviewUrl = `${appUrl}${params.reviewPath || '/admin/applications'}`;
  const subject = `New application: ${params.programName} by ${params.applicantName}`;
  const preheader = `${params.applicantName} (${params.applicantEmail}) applied for ${params.programName}.`;

  const bodyHtml = `
    ${renderAdminIdentityTiles({
      name: params.applicantName || 'Student',
      email: params.applicantEmail,
      uid: params.applicantUid || params.applicationId,
      transactionId: params.applicationId,
    })}
    <div style="margin-top:14px;">
      ${renderDetailTable([
        { label: 'Program', value: params.programName },
        ...(params.applicantPhone ? [{ label: 'Phone / WhatsApp', value: params.applicantPhone, mono: true }] : []),
        ...(params.institution ? [{ label: 'Institution', value: params.institution }] : []),
        ...(params.city ? [{ label: 'City', value: params.city }] : []),
        { label: 'Application ID', value: formatShortTxId(params.applicationId), mono: true },
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    ${
      params.statement
        ? `<div style="margin-top:14px;">
            ${renderAlertBox({
              label: 'STATEMENT / NOTE',
              bodyHtml: escapeEmailMultiline(params.statement),
              bgColor: '#f8fafc',
              labelColor: '#64748b',
              textColor: '#0f172a',
            })}
          </div>`
        : ''
    }
    <div style="margin-top:18px;">
      ${renderPillButton('Review application in Admin Panel', reviewUrl, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'ADMIN NOTICE',
    pillColor: '#1e2547',
    iconSymbol: '&#9993;',
    heading: `New ${params.programName} application`,
    subtitle: `From ${params.applicantName} · ${timeStr}`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    `BOARDLY ADMIN — ${subject}`,
    `Applicant: ${params.applicantName} (${params.applicantEmail})`,
    ...(params.applicantPhone ? [`Phone: ${params.applicantPhone}`] : []),
    ...(params.institution ? [`Institution: ${params.institution}`] : []),
    ...(params.city ? [`City: ${params.city}`] : []),
    ...(params.statement ? [`Statement: ${params.statement}`] : []),
    `Application ID: ${params.applicationId}`,
    `Time (PKT): ${timeStr}`,
    `Review: ${reviewUrl}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildApplicationDecisionApplicantEmail(params: {
  applicantName: string;
  studentEmail?: string;
  programName: string;
  decision: 'approved' | 'rejected';
  codeOrBadge?: string;
  reason?: string;
  ctaPath?: string;
  decidedAt?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  if (params.decision === 'approved') {
    return email12ExaminerApproved({
      studentName: params.applicantName,
      studentEmail: params.studentEmail,
      ctaPath: params.ctaPath || '/dashboard/captain',
      appUrl: params.appUrl,
    });
  }
  return email13ExaminerDeclined({
    studentName: params.applicantName,
    studentEmail: params.studentEmail,
    note: params.reason,
    appUrl: params.appUrl,
  });
}

export function buildReferralEventEmail(params: {
  recipientRole: 'referrer' | 'friend';
  recipientName: string;
  recipientEmail?: string;
  counterpartyName: string;
  stage: 'confirmed' | 'credited';
  kobansCredited?: number;
  balanceBefore?: number;
  newBalance?: number;
  referralCode?: string;
  transactionId?: string;
  timestamp?: Date | string | number;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.timestamp);
  const isCredited = params.stage === 'credited';
  const isReferrer = params.recipientRole === 'referrer';
  const rewardKobans = Math.max(0, Math.floor(Number(params.kobansCredited ?? (isReferrer ? 5000 : 1000))));
  const hasNewBal = typeof params.newBalance === 'number' && Number.isFinite(params.newBalance);
  const afterBal = hasNewBal ? Math.max(0, Math.floor(params.newBalance!)) : undefined;
  const beforeBal =
    typeof params.balanceBefore === 'number' && Number.isFinite(params.balanceBefore)
      ? Math.max(0, Math.floor(params.balanceBefore))
      : afterBal !== undefined
        ? Math.max(0, afterBal - rewardKobans)
        : undefined;

  const subject = isCredited
    ? `+${rewardKobans.toLocaleString()} Kobans credited! Referral reward with ${params.counterpartyName} — Boardly`
    : `Referral confirmed with ${params.counterpartyName} — Boardly`;
  const preheader = isCredited
    ? `+${rewardKobans.toLocaleString()} Kobans have been added to your Boardly wallet${
        afterBal !== undefined ? ` · New balance: ${afterBal.toLocaleString()} Kobans` : ''
      }.`
    : `Your two-way referral link with ${params.counterpartyName} is confirmed!`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      ${
        isCredited
          ? `Awesome work, <strong style="color:#0f172a;">${escapeEmailHtml(params.recipientName || 'Student')}</strong>! Your referral milestone with <strong style="color:#0f172a;">${escapeEmailHtml(params.counterpartyName)}</strong> is complete and your Kobans have been credited.`
          : `Hi <strong style="color:#0f172a;">${escapeEmailHtml(params.recipientName || 'Student')}</strong>, your referral connection with <strong style="color:#0f172a;">${escapeEmailHtml(params.counterpartyName)}</strong> is confirmed. Complete 20 practice MCQs with a verified email to unlock your <strong style="color:#b45309;">+${rewardKobans.toLocaleString()} Kobans</strong> reward.`
      }
    </p>
    ${
      isCredited
        ? renderKobanHighlightBox({
            label: isReferrer ? 'Referrer Bonus' : 'Friend Welcome Bonus',
            amountText: `+${rewardKobans.toLocaleString()} Kobans`,
            subtext:
              afterBal !== undefined && beforeBal !== undefined
                ? `Balance before: ${beforeBal.toLocaleString()} Kobans · New balance: ${afterBal.toLocaleString()} Kobans`
                : afterBal !== undefined
                  ? `New wallet balance: ${afterBal.toLocaleString()} Kobans`
                  : 'Credited to your Boardly wallet',
          })
        : ''
    }
    <div style="margin-top:16px;">
      ${renderDetailTable([
        { label: isReferrer ? 'Referred classmate' : 'Invited by', value: params.counterpartyName },
        { label: 'Event type', value: formatEmailEventLabel('REFERRAL_REWARD') },
        { label: 'Status', value: isCredited ? 'Kobans Credited' : 'Confirmed · Qualifying', tone: isCredited ? 'green' : 'gold' },
        { label: 'Kobans reward', value: `+${rewardKobans.toLocaleString()} Kobans`, tone: 'gold' },
        ...(isCredited && beforeBal !== undefined
          ? [{ label: 'Balance before', value: `${beforeBal.toLocaleString()} Kobans`, tone: 'muted' as const }]
          : []),
        ...(isCredited && afterBal !== undefined
          ? [{ label: 'New balance', value: `${afterBal.toLocaleString()} Kobans`, tone: 'gold' as const }]
          : []),
        ...(params.referralCode ? [{ label: 'Referral code', value: params.referralCode, mono: true }] : []),
        ...(params.transactionId
          ? [{ label: 'Transaction ID', value: formatShortTxId(params.transactionId), mono: true }]
          : []),
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('View referrals & rewards', `${appUrl}/dashboard/rewards`, isCredited ? '#b45309' : '#15803d')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: isCredited ? '#d97706' : '#16a34a',
    headerGradient: isCredited
      ? 'linear-gradient(135deg,#f59e0b 0%,#b45309 100%)'
      : 'linear-gradient(135deg,#22c55e 0%,#15803d 100%)',
    pillText: isCredited ? 'REFERRAL REWARD' : 'REFERRAL LINKED',
    pillColor: isCredited ? '#b45309' : '#15803d',
    iconSymbol: '&#9733;',
    heading: isCredited
      ? `+${rewardKobans.toLocaleString()} Kobans added`
      : `Referral confirmed with ${params.counterpartyName}`,
    subtitle: isCredited ? 'Your referral milestone reward is in your wallet.' : 'Complete 20 MCQs to unlock your bonus.',
    bodyHtml,
    recipientEmail: params.recipientEmail,
    appUrl,
  });

  const text = [
    `BOARDLY REFERRALS — ${subject}`,
    '',
    `Hi ${params.recipientName || 'Student'},`,
    `Connection: ${params.counterpartyName}`,
    `Event type: ${formatEmailEventLabel('REFERRAL_REWARD')}`,
    `Status: ${isCredited ? 'Kobans Credited' : 'Referral Confirmed'}`,
    `Kobans received: +${rewardKobans.toLocaleString()} Kobans`,
    ...(isCredited && beforeBal !== undefined ? [`Balance before: ${beforeBal.toLocaleString()} Kobans`] : []),
    ...(isCredited && afterBal !== undefined ? [`New balance: ${afterBal.toLocaleString()} Kobans`] : []),
    `Time (PKT): ${timeStr}`,
    '',
    `View Rewards: ${appUrl}/dashboard/rewards`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildAdminSampleTestEmail(params: {
  adminEmail: string;
  emailFrom: string;
  adminRecipientsList: string[];
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime();
  const subject = `System diagnostic: Transactional Email Pipeline Verified (${timeStr})`;
  const preheader = `Resend API verification succeeded for ${params.adminEmail}.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      This sample email confirms that your server-side <span style="font-family:${MONO_STACK};">/api/send-email</span> endpoint, Resend API key, unified email template engine, and domain sender identity are working properly.
    </p>
    ${renderDetailTable([
      { label: 'Triggered by admin', value: params.adminEmail, mono: true },
      { label: 'EMAIL_FROM', value: params.emailFrom, mono: true },
      { label: 'ADMIN_EMAILS', value: params.adminRecipientsList.join(', '), mono: true },
      { label: 'Template system', value: 'Unified Boardly Email Templates (emails.ts)', tone: 'green' },
      { label: 'Time (PKT)', value: timeStr },
    ])}
    <div style="margin-top:18px;">
      ${renderPillButton('Open Admin Email Logs', `${appUrl}/admin/health`, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'DIAGNOSTIC',
    pillColor: '#1e2547',
    iconSymbol: '&#10003;',
    heading: 'Email pipeline verified',
    subtitle: `Resend API + unified templates active · ${timeStr}`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    'BOARDLY TEST — Transactional Email Pipeline Verified',
    `Triggered By: ${params.adminEmail}`,
    `EMAIL_FROM: ${params.emailFrom}`,
    `ADMIN_EMAILS: ${params.adminRecipientsList.join(', ')}`,
    `Time (PKT): ${timeStr}`,
    'Internal admin notification',
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// 24. PLAN WRAPPERS & ADMIN PLAN COPIES (UNIFIED TABLE DESIGN)
// ─────────────────────────────────────────────────────────────────────────────

export function buildProRequestReceivedStudentEmail(params: {
  studentName: string;
  studentEmail?: string;
  planName: string;
  planId?: string;
  planTier?: PaidPlanTier | string;
  billingCycle?: 'monthly' | 'annual' | string;
  durationDays: number;
  amountPkr?: number;
  pkrAmount?: number;
  originalPkr?: number;
  discountPkr?: number;
  orderId?: string;
  paymentMethod: string;
  transactionId: string;
  submittedAt?: Date | string | number;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): RenderedEmailTemplate {
  const tier = resolvePaidPlanTier(params.planTier, params.planId, params.planName);
  const style = getPlanEmailStyle(tier, params.plansConfig);
  const cycle = resolvePlanBillingCycle({
    billingCycle: params.billingCycle,
    planId: params.planId,
    planName: params.planName,
    durationDays: params.durationDays,
  });
  const isAnnual = cycle === 'annual';
  const defaultPkr = isAnnual ? style.annualPricePkr : style.monthlyPricePkr;
  const pkr = Number(params.pkrAmount ?? params.amountPkr ?? defaultPkr);
  const methodDisplay = formatPaymentMethodLabel(params.paymentMethod);

  return email04OrderConfirmation({
    studentName: params.studentName,
    studentEmail: params.studentEmail,
    plan: tier,
    billingCycle: isAnnual ? 'annual' : 'monthly',
    planName: params.planName,
    orderId: params.orderId || params.transactionId,
    paymentMethod: methodDisplay,
    originalPkr: params.originalPkr,
    discountPkr: params.discountPkr,
    totalPkr: pkr,
    date: params.submittedAt,
    plansConfig: params.plansConfig,
    appUrl: params.appUrl,
  });
}

export function buildProRequestReceivedAdminEmail(params: {
  requestId: string;
  studentUid: string;
  studentName: string;
  studentEmail: string;
  planName: string;
  planId?: string;
  planTier?: PaidPlanTier | string;
  billingCycle?: 'monthly' | 'annual' | string;
  durationDays: number;
  amountPkr?: number;
  pkrAmount?: number;
  paymentMethod: string;
  transactionId: string;
  submittedAt?: Date | string | number;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.submittedAt);
  const tier = resolvePaidPlanTier(params.planTier, params.planId, params.planName);
  const style = getPlanEmailStyle(tier, params.plansConfig);
  const isAnnual =
    resolvePlanBillingCycle({
      billingCycle: params.billingCycle,
      planId: params.planId,
      planName: params.planName,
      durationDays: params.durationDays,
    }) === 'annual';
  const pkr = Number(
    params.pkrAmount ?? params.amountPkr ?? (isAnnual ? style.annualPricePkr : style.monthlyPricePkr)
  );
  const methodDisplay = formatPaymentMethodLabel(params.paymentMethod);
  const eventLabel = formatEmailEventLabel(
    tier === 'max'
      ? 'MAX_REQUEST_RECEIVED'
      : tier === 'plus'
        ? 'PLUS_REQUEST_RECEIVED'
        : 'PRO_REQUEST_RECEIVED'
  );
  const subject = `${eventLabel}: ${params.planName} (PKR ${pkr.toLocaleString()}) by ${params.studentName || 'Student'}`;
  const preheader = `${params.studentName} (${params.studentEmail}) submitted TID ${params.transactionId} via ${methodDisplay}.`;
  const reviewUrl = `${appUrl}/admin/payments?type=plans&request_id=${encodeURIComponent(params.requestId)}`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      A student submitted a PKR payment transfer for <strong style="color:#0f172a;">${escapeEmailHtml(style.name)}</strong> verification.
    </p>
    ${renderAdminIdentityTiles({
      name: params.studentName || 'Student',
      email: params.studentEmail,
      uid: params.studentUid,
      transactionId: params.transactionId || params.requestId,
    })}
    <div style="margin-top:14px;">
      ${renderDetailTable([
        { label: 'Event type', value: eventLabel },
        { label: 'Plan', value: `${params.planName} (${params.durationDays} days)` },
        { label: 'Amount (PKR)', value: `PKR ${pkr.toLocaleString()}`, tone: 'gold' },
        { label: 'Payment method', value: methodDisplay },
        { label: 'Transaction ID (TID)', value: params.transactionId, mono: true },
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('Review in Admin Payments', reviewUrl, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'ADMIN NOTICE',
    pillColor: '#1e2547',
    iconSymbol: escapeEmailHtml(style.symbol),
    heading: `${eventLabel}: ${params.planName}`,
    subtitle: `${params.studentName || 'Student'} · PKR ${pkr.toLocaleString()}`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    `BOARDLY ADMIN — ${subject}`,
    '',
    `Student: ${params.studentName} (${params.studentEmail})`,
    `User ID: ${params.studentUid}`,
    `Plan: ${params.planName} (${params.durationDays} days)`,
    `Amount: PKR ${pkr.toLocaleString()}`,
    `Method: ${methodDisplay}`,
    `TID: ${params.transactionId}`,
    `Time (PKT): ${timeStr}`,
    '',
    `Review: ${reviewUrl}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildProActivatedStudentEmail(params: {
  studentName: string;
  studentEmail?: string;
  planName: string;
  planId?: string;
  planTier?: PaidPlanTier | string;
  billingCycle?: 'monthly' | 'annual' | 'custom' | string;
  durationDays: number;
  expiryFormatted?: string;
  expiresAtLabel?: string;
  wasExtension?: boolean;
  previousExpiryLabel?: string | null;
  paymentMethod?: string;
  paidWith?: 'kobans' | 'pkr' | 'admin';
  amountPkr?: number;
  pkrAmount?: number;
  kobansSpent?: number;
  balanceBefore?: number;
  newBalance?: number;
  transactionId?: string;
  activatedAt?: Date | string | number;
  activatedOn?: Date | string | number;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): RenderedEmailTemplate {
  const tier = resolvePaidPlanTier(params.planTier, params.planId, params.planName);
  const billingCycle = resolvePlanBillingCycle({
    billingCycle: params.billingCycle,
    planId: params.planId,
    planName: params.planName,
    durationDays: params.durationDays,
  });
  const expiryLabel = params.expiresAtLabel || params.expiryFormatted || 'Active';

  return email06PlanActivated({
    plan: tier,
    planId: params.planId,
    planName: params.planName,
    billingCycle,
    durationDays: params.durationDays,
    studentName: params.studentName,
    studentEmail: params.studentEmail,
    activatedOn: params.activatedOn ?? params.activatedAt,
    validUntil: expiryLabel,
    plansConfig: params.plansConfig,
    appUrl: params.appUrl,
  });
}

export function buildProActivatedAdminEmail(params: {
  studentUid: string;
  studentName: string;
  studentEmail?: string;
  planName: string;
  planId?: string;
  planTier?: PaidPlanTier | string;
  billingCycle?: 'monthly' | 'annual' | 'custom' | string;
  durationDays: number;
  expiryFormatted?: string;
  expiresAtLabel?: string;
  paymentMethod?: string;
  paidWith?: 'kobans' | 'pkr' | 'admin';
  amountPkr?: number;
  pkrAmount?: number;
  kobansSpent?: number;
  balanceBefore?: number;
  newBalance?: number;
  transactionId?: string;
  adminEmail?: string;
  activatedAt?: Date | string | number;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): RenderedEmailTemplate {
  const appUrl = normalizeAppUrl(params.appUrl);
  const timeStr = formatEmailPktDateTime(params.activatedAt);
  const expiryLabel = params.expiresAtLabel || params.expiryFormatted || 'Active';
  const tier = resolvePaidPlanTier(params.planTier, params.planId, params.planName);
  const style = getPlanEmailStyle(tier, params.plansConfig);
  const isAnnual =
    resolvePlanBillingCycle({
      billingCycle: params.billingCycle,
      planId: params.planId,
      planName: params.planName,
      durationDays: params.durationDays,
    }) === 'annual';
  const isKobanPayment =
    params.paidWith === 'kobans' ||
    (typeof params.kobansSpent === 'number' && params.kobansSpent > 0);
  const spent = isKobanPayment ? Math.abs(Math.floor(params.kobansSpent || 0)) : 0;
  const pkr = Number(
    params.pkrAmount ?? params.amountPkr ?? (isAnnual ? style.annualPricePkr : style.monthlyPricePkr)
  );
  const eventLabel = formatEmailEventLabel(
    tier === 'max'
      ? isKobanPayment
        ? 'MAX_PASS_PURCHASE'
        : 'MAX_PASS_ACTIVATED'
      : tier === 'plus'
        ? isKobanPayment
          ? 'PLUS_PASS_PURCHASE'
          : 'PLUS_PASS_ACTIVATED'
        : isKobanPayment
          ? 'PRO_PASS_PURCHASE'
          : 'PRO_PASS_ACTIVATED'
  );
  const methodLabel = isKobanPayment
    ? 'Kobans Wallet'
    : params.paidWith === 'admin'
      ? 'Admin Grant'
      : formatPaymentMethodLabel(params.paymentMethod || 'jazzcash');
  const txId = params.transactionId || `${tier}_${Date.now()}`;
  const txUrl = `${appUrl}/admin/wallets/${encodeURIComponent(params.studentUid)}?tx=${encodeURIComponent(txId)}`;

  const subject = isKobanPayment
    ? `${eventLabel}: ${params.planName} (-${spent.toLocaleString()} Kobans) by ${params.studentName || 'Student'}`
    : `${eventLabel}: ${params.planName} (PKR ${pkr.toLocaleString()}) by ${params.studentName || 'Student'}`;
  const preheader = `${params.studentName} activated ${params.planName} until ${expiryLabel}.`;

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-family:${FONT_STACK};font-size:14px;line-height:1.6;color:#334155;">
      <strong style="color:#0f172a;">${escapeEmailHtml(style.name)}</strong> was activated via <strong style="color:#0f172a;">${escapeEmailHtml(methodLabel)}</strong>${
        params.adminEmail ? ` (approved by ${escapeEmailHtml(params.adminEmail)})` : ''
      }.
    </p>
    ${renderAdminIdentityTiles({
      name: params.studentName || 'Student',
      email: params.studentEmail || 'Not linked',
      uid: params.studentUid,
      transactionId: txId,
    })}
    <div style="margin-top:14px;">
      ${renderDetailTable([
        { label: 'Event type', value: eventLabel },
        { label: 'Plan', value: `${params.planName} (${params.durationDays} days)` },
        { label: `${style.shortName} active until`, value: expiryLabel, tone: 'gold' },
        { label: 'Payment method', value: methodLabel },
        ...(isKobanPayment
          ? [
              ...(typeof params.balanceBefore === 'number'
                ? [{ label: 'Balance before', value: `${params.balanceBefore.toLocaleString()} Kobans`, tone: 'muted' as const }]
                : []),
              { label: 'Kobans spent', value: `-${spent.toLocaleString()} Kobans`, tone: 'red' as const },
              ...(typeof params.newBalance === 'number'
                ? [{ label: 'New balance', value: `${params.newBalance.toLocaleString()} Kobans`, tone: 'gold' as const }]
                : []),
            ]
          : [{ label: 'Amount paid', value: `PKR ${pkr.toLocaleString()}`, tone: 'gold' as const }]),
        { label: 'Transaction ID', value: formatShortTxId(txId), mono: true },
        { label: 'Time (PKT)', value: timeStr },
      ])}
    </div>
    <div style="margin-top:18px;">
      ${renderPillButton('View this transaction', txUrl, '#1e2547')}
    </div>
  `;

  const html = renderCardFrame({
    preheader,
    headerBgFallback: '#1e2547',
    headerGradient: 'linear-gradient(135deg,#2d3460 0%,#1c2240 100%)',
    pillText: 'ADMIN NOTICE',
    pillColor: '#1e2547',
    iconSymbol: escapeEmailHtml(style.symbol),
    heading: `${eventLabel} · ${params.studentName || 'Student'}`,
    subtitle: `${params.planName} · Active until ${expiryLabel}`,
    bodyHtml,
    adminFooterOnly: true,
    appUrl,
  });

  const text = [
    `BOARDLY ADMIN — ${subject}`,
    '',
    `Student: ${params.studentName} (${params.studentEmail || 'Not linked'})`,
    `User ID: ${params.studentUid}`,
    `Plan: ${params.planName} (${params.durationDays} days)`,
    `Active until: ${expiryLabel}`,
    `Method: ${methodLabel}`,
    ...(isKobanPayment && typeof params.balanceBefore === 'number'
      ? [`Balance before: ${params.balanceBefore.toLocaleString()} Kobans`]
      : []),
    ...(isKobanPayment ? [`Kobans spent: -${spent.toLocaleString()} Kobans`] : []),
    ...(isKobanPayment && typeof params.newBalance === 'number'
      ? [`New balance: ${params.newBalance.toLocaleString()} Kobans`]
      : []),
    `Transaction ID: ${txId}`,
    `Time (PKT): ${timeStr}`,
    '',
    `View this transaction: ${txUrl}`,
  ].join('\n');

  return { subject: sanitizeHeaderText(subject), preheader, html, text };
}

export function buildProRequestRejectedStudentEmail(params: {
  studentName: string;
  studentEmail?: string;
  planName: string;
  planId?: string;
  planTier?: PaidPlanTier | string;
  amountPkr?: number;
  pkrAmount?: number;
  paymentMethod?: string;
  orderId?: string;
  transactionId?: string;
  reason: string;
  rejectedAt?: Date | string | number;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): RenderedEmailTemplate {
  const tier = resolvePaidPlanTier(params.planTier, params.planId, params.planName);
  const style = getPlanEmailStyle(tier, params.plansConfig);
  const pkr = Number(params.pkrAmount ?? params.amountPkr ?? style.monthlyPricePkr);

  return email05PaymentFailed({
    studentName: params.studentName,
    studentEmail: params.studentEmail,
    orderId: params.orderId || params.transactionId || 'ORD-PENDING',
    amountPkr: pkr,
    reason: params.reason || 'The payment reference could not be verified.',
    appUrl: params.appUrl,
  });
}

export function buildPlanExpiryReminderEmail(params: {
  studentName: string;
  studentEmail?: string;
  planTier: PaidPlanTier | string;
  planId?: string;
  planName?: string;
  expiresAtLabel: string;
  daysLeft: number;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): RenderedEmailTemplate {
  const tier = resolvePaidPlanTier(params.planTier, params.planId, params.planName);
  return email09PlanExpiring({
    plan: tier,
    daysLeft: params.daysLeft,
    expiresOn: params.expiresAtLabel,
    studentName: params.studentName,
    studentEmail: params.studentEmail,
    plansConfig: params.plansConfig,
    appUrl: params.appUrl,
  });
}

export function buildPlanExpiredEmail(params: {
  studentName: string;
  studentEmail?: string;
  planTier: PaidPlanTier | string;
  planId?: string;
  planName?: string;
  expiredAtLabel: string;
  plansConfig?: Partial<PlansConfigDoc> | null;
  appUrl?: string;
}): RenderedEmailTemplate {
  const tier = resolvePaidPlanTier(params.planTier, params.planId, params.planName);
  return email10PlanEnded({
    plan: tier,
    endedOn: params.expiredAtLabel,
    studentName: params.studentName,
    studentEmail: params.studentEmail,
    plansConfig: params.plansConfig,
    appUrl: params.appUrl,
  });
}

/**
 * Exact template registry keyed by the canonical template filenames.
 */
export const BOARDLY_EMAIL_TEMPLATES = {
  '01_verify_email': email01VerifyEmail,
  '01b_auth_code': email01bAuthCode,
  '02_welcome': email02Welcome,
  '03_password_reset': email03PasswordReset,
  '03b_password_changed': email03bPasswordChanged,
  '03c_new_login': email03cNewLogin,
  '03d_security_alert': email03dSecurityAlert,
  '04_order_confirmation': email04OrderConfirmation,
  '05_payment_failed': email05PaymentFailed,
  '06_plan_activated': email06PlanActivated,
  '07_receipt': email07Receipt,
  '08_coupon_pass': email08CouponPass,
  '09_plan_expiring': email09PlanExpiring,
  '10_plan_ended': email10PlanEnded,
  '11_limit_reached': email11LimitReached,
  '12_examiner_approved': email12ExaminerApproved,
  '13_examiner_declined': email13ExaminerDeclined,
  '14_new_test_published': email14NewTestPublished,
  '15_announcement': email15Announcement,
  '16_contact_inquiry_admin': email16ContactInquiryAdmin,
  '17_contact_autoreply': email17ContactAutoreply,
} as const;
