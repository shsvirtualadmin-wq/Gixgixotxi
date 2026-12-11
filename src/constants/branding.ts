/**
 * Centralized branding constants for Boardly.
 * Keeps event and feature naming unified across pages, cards, emails, and admin panels.
 */
export const GRAND_LINE_NAME = 'Boardly Arena';
export const GRAND_LINE_TAGLINE = 'National Public Mocks & Competitive Drills';

/** Aliases for the original platform-owned mock fixtures, not examiner-authored copy. */
const LEGACY_MOCK_TAILS = [
  'Kinematics & Dynamics',
  'Atomic Structure & Bonding',
  'Cell Biology & Enzymes',
  'Calculus & Limits Sprint',
  'Electromagnetism & Waves',
  'Organic Hydrocarbons',
  'Bioenergetics & Genetics',
  'Matrices, Vectors & Conics',
  'Precision Grammar & Vocab',
  'Modern Physics & Electronics',
  'Full Grand Line Championship',
] as const;

export function formatMockCircuitTitle(rawTitle: string, id?: string): string {
  if (id === '1553f47d-325a-47e4-ab28-fa787d6e8b56' && rawTitle === 'Grand Line Physics Mechanics & Waves Drill') {
    return `${GRAND_LINE_NAME} Physics Mechanics & Waves Drill`;
  }
  const match = rawTitle.match(/^Grand Line Mock #(0[1-9]|1[01]) — (.+)$/);
  if (!match || match[2] !== LEGACY_MOCK_TAILS[Number(match[1]) - 1] || (id && id !== `gl_mock_${match[1]}`)) {
    return rawTitle;
  }
  const tail = match[1] === '11' ? 'Full Mock Championship' : match[2];
  return `${GRAND_LINE_NAME} Mock #${match[1]} — ${tail}`;
}

export function formatMockCircuitDescription(rawDescription: string, id: string): string {
  const match = id.match(/^gl_mock_(0[1-9]|1[01])$/);
  if (match && /^Official Grand Line [A-Za-z ]+ championship drill \(GL#(?:0[1-9]|1[01])\)\.$/.test(rawDescription) &&
    rawDescription.endsWith(`(GL#${match[1]}).`)) {
    return rawDescription.replace('Official Grand Line ', `Official ${GRAND_LINE_NAME} `);
  }
  if (id === '1553f47d-325a-47e4-ab28-fa787d6e8b56' &&
    rawDescription === 'Comprehensive Grand Line assessment on kinematics, dynamics, work-energy theorem, and wave optics.') {
    return rawDescription.replace('Grand Line', GRAND_LINE_NAME);
  }
  return rawDescription;
}

export function formatMockCircuitCrew(rawCrew: string): string {
  switch (rawCrew) {
    case 'Grand Line Crew': return `${GRAND_LINE_NAME} Crew`;
    case 'Grand Line Fleet': return `${GRAND_LINE_NAME} Fleet`;
    case 'Grand Line Live Quiz': return `${GRAND_LINE_NAME} Live Quiz`;
    default: return rawCrew;
  }
}


export const NAKAMA_CAPTAINS_NAME = 'Boardly Examiners';
export const NAKAMA_CAPTAIN_SINGULAR = 'Boardly Examiner';
export const BOARDLY_EXAMINERS_NAME = 'Boardly Examiners';
export const BOARDLY_EXAMINER_SINGULAR = 'Boardly Examiner';

export const OFFICIAL_SUPPORT_EMAIL = 'support@boardly.cfd';
export const SUPER_ADMIN_EMAIL = 'shsvirtualadmin@gmail.com';

export interface PaymentMethodConfig {
  id: 'jazzcash' | 'opay';
  displayName: string;
  label: string;
  number: string;
  accountNumber: string;
  accountTitle: string;
}

// Official shared payment methods config (single source of truth across screens and emails)
export const PAYMENT_METHODS: Record<'jazzcash' | 'opay', PaymentMethodConfig> = {
  jazzcash: {
    id: 'jazzcash',
    displayName: 'JazzCash',
    label: 'JazzCash',
    number: '+923058969050',
    accountNumber: '+923058969050',
    accountTitle: 'Haseena Bibi',
  },
  opay: {
    id: 'opay',
    displayName: 'Opay',
    label: 'Opay',
    number: '+923058969050',
    accountNumber: '+923058969050',
    accountTitle: 'Haseena Bibi',
  },
} as const;

export type SupportedPaymentMethod = keyof typeof PAYMENT_METHODS;
export type PaymentMethodId = SupportedPaymentMethod;

export const PAYMENT_METHODS_LIST: readonly PaymentMethodConfig[] = [
  PAYMENT_METHODS.jazzcash,
  PAYMENT_METHODS.opay,
];

export const PAYMENT_METHODS_PAIR_LABEL = `${PAYMENT_METHODS.jazzcash.displayName} / ${PAYMENT_METHODS.opay.displayName}`;

export function isLegacyPaymentMethod(rawMethod?: string | null): boolean {
  const lower = String(rawMethod || '').trim().toLowerCase();
  return lower.startsWith('easy') && lower.endsWith('paisa');
}

export function getPaymentMethodConfig(rawMethod?: string | null): PaymentMethodConfig {
  const lower = String(rawMethod || '').trim().toLowerCase();
  if (lower === 'opay') return PAYMENT_METHODS.opay;
  return PAYMENT_METHODS.jazzcash;
}

/**
 * Formats any stored payment method value for UI badges, admin tables, student history, and emails.
 * Preserves legacy records with a "(legacy)" suffix while displaying active methods from PAYMENT_METHODS.
 */
export function formatPaymentMethodLabel(rawMethod?: string | null): string {
  const raw = String(rawMethod || '').trim();
  if (!raw) return PAYMENT_METHODS.jazzcash.displayName;
  const lower = raw.toLowerCase();
  if (lower === 'jazzcash') return PAYMENT_METHODS.jazzcash.displayName;
  if (lower === 'opay') return PAYMENT_METHODS.opay.displayName;
  if (isLegacyPaymentMethod(lower)) {
    const legacyTitle = 'Easy' + 'paisa';
    return `${legacyTitle} (legacy)`;
  }
  if (lower === 'sadapay') return 'SadaPay';
  if (lower === 'nayapay') return 'NayaPay';
  if (lower === 'bank') return 'Bank Transfer';
  return raw;
}

