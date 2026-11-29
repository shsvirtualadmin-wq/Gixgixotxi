import React from 'react';

export type BaiIconName =
  | 'menu'
  | 'x'
  | 'ghost'
  | 'plus'
  | 'gear'
  | 'updn'
  | 'mic'
  | 'micoff'
  | 'wave'
  | 'vol'
  | 'endc'
  | 'up'
  | 'stop'
  | 'cam'
  | 'img'
  | 'file'
  | 'stack'
  | 'globe'
  | 'fx'
  | 'brain'
  | 'arrow'
  | 'back'
  | 'chat'
  | 'users'
  | 'save'
  | 'user'
  | 'card'
  | 'bolt'
  | 'lock'
  | 'sliders'
  | 'vib'
  | 'moon'
  | 'out'
  | 'check'
  | 'search'
  | 'sun'
  | 'trash';

const PATHS: Record<BaiIconName, React.ReactNode> = {
  menu: <path d="M4 8h16M4 15h10" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  ghost: (
    <>
      <path d="M5 20V11a7 7 0 0114 0v9l-3-2-2 2-2-2-2 2-2-2z" />
      <circle cx="10" cy="11" r="1" />
      <circle cx="14" cy="11" r="1" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8l1.6 2.2 2.7-.5 1 2.6 2.5 1.3-.6 2.7L21 12l-1.3 2.1.6 2.7-2.5 1.3-1 2.6-2.7-.5L12 21.2 10.4 19l-2.7.5-1-2.6-2.5-1.3.6-2.7L3 12l1.3-2.1-.6-2.7 2.5-1.3 1-2.6 2.7.5z" />
    </>
  ),
  updn: <path d="M8 10l4-4 4 4M8 14l4 4 4-4" />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0014 0M12 18v3" />
    </>
  ),
  micoff: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0014 0M12 18v3M3 3l18 18" />
    </>
  ),
  wave: <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4" />,
  vol: <path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11" />,
  endc: <path d="M3 14c5-5 13-5 18 0l-2.5 3.5-3.5-1.5v-3c-2-.8-4-.8-6 0v3L5.5 17.5z" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none" />,
  cam: (
    <>
      <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  img: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5" />
    </>
  ),
  file: <path d="M6 3h8l4 4v14H6zM14 3v4h4" />,
  stack: <path d="M5 8h14M7 5h10M6 8l1 12h10l1-12" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </>
  ),
  fx: <path d="M5 19c3 0 3-14 6-14M5 12h7M14 12l6 7M20 12l-6 7" />,
  brain: (
    <path d="M12 5a3 3 0 00-5 2 3 3 0 00-1 5 3 3 0 002 4 3 3 0 006 0V5zM12 5a3 3 0 015 2 3 3 0 011 5 3 3 0 01-2 4 3 3 0 01-4 1" />
  ),
  arrow: <path d="M9 5l7 7-7 7" />,
  back: <path d="M15 5l-7 7 7 7" />,
  chat: <path d="M5 5h14v10H10l-5 4z" />,
  users: (
    <>
      <circle cx="9" cy="9" r="3.5" />
      <path d="M3 20c0-4 3-6 6-6s6 2 6 6M16 6a3 3 0 010 6M18 14c2 1 3 3 3 6" />
    </>
  ),
  save: <path d="M6 4h12v17l-6-4-6 4z" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </>
  ),
  card: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="3" />
      <path d="M3 11h18" />
    </>
  ),
  bolt: <path d="M13 3L5 14h6l-1 7 8-11h-6z" />,
  lock: <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" />,
  sliders: (
    <>
      <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
      <circle cx="15" cy="8" r="2" />
      <circle cx="9" cy="16" r="2" />
    </>
  ),
  vib: (
    <>
      <rect x="8" y="3" width="8" height="18" rx="2" />
      <path d="M4 8v8M20 8v8" />
    </>
  ),
  moon: <path d="M20 14A8 8 0 0110 4a8 8 0 1010 10z" />,
  out: <path d="M9 4H5v16h4M14 8l5 4-5 4M19 12H9" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2" />
    </>
  ),
  trash: <path d="M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12" />,
};

export const BaiIcon: React.FC<{ name: BaiIconName; size?: number; className?: string }> = ({
  name,
  size = 20,
  className = '',
}) => (
  <svg
    className={`bai-i ${className}`.trim()}
    viewBox="0 0 24 24"
    width={size}
    height={size}
    aria-hidden="true"
  >
    {PATHS[name]}
  </svg>
);
