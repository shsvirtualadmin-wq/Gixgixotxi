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

/**
 * Exact template registry keyed by the canonical template filenames.
 */
export const BOARDLY_EMAIL_TEMPLATES = {
  '01_verify_email': email01VerifyEmail,
  '02_welcome': email02Welcome,
  '03_password_reset': email03PasswordReset,
  '03b_password_changed': email03bPasswordChanged,
  '03c_new_login': email03cNewLogin,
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
