import React from 'react';

export type CommonsIconName =
  | 'back'
  | 'chat'
  | 'send'
  | 'mark'
  | 'chev'
  | 'anon'
  | 'ai'
  | 'x'
  | 'check'
  | 'help'
  | 'bell'
  | 'dots'
  | 'more'
  | 'photo'
  | 'file'
  | 'search'
  | 'lib'
  | 'shield'
  | 'guidelines'
  | 'ref'
  | 'doubt'
  | 'book'
  | 'uni'
  | 'dn'
  | 'clock'
  | 'dl'
  | 'flag'
  | 'trash';

interface CommonsIconProps {
  name: CommonsIconName;
  size?: number;
  className?: string;
}

export const CommonsIcon: React.FC<CommonsIconProps> = ({
  name,
  size = 20,
  className = '',
}) => {
  return (
    <svg
      className={`cm-i ${className}`}
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'back' && <path d="M15 5l-7 7 7 7" />}
      {name === 'chat' && (
        <path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.5A8 8 0 1121 12z" />
      )}
      {name === 'send' && <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />}
      {name === 'mark' && <path d="M7 4h10v16l-5-4-5 4z" />}
      {(name === 'chev' || name === 'dn') && <path d="M6 9l6 6 6-6" />}
      {name === 'anon' && (
        <path d="M3 3l18 18M10.6 6.2A9 9 0 0121 12a13 13 0 01-3 3.8M6.5 7.5A13 13 0 003 12s3.5 6 9 6c1.2 0 2.3-.3 3.3-.7M9.9 9.9a3 3 0 004.2 4.2" />
      )}
      {name === 'ai' && (
        <path d="M11 3l1.9 5.6L18.5 10.5 12.9 12.4 11 18l-1.9-5.6L3.5 10.5 9.1 8.6zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
      )}
      {name === 'x' && <path d="M6 6l12 12M18 6L6 18" />}
      {name === 'check' && <path d="M5 12.5l4.5 4.5L19 7.5" />}
      {(name === 'help' || name === 'doubt') && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.5a2.5 2.5 0 115 0c0 1.7-2.5 2-2.5 4M12 17h.01" />
        </>
      )}
      {name === 'bell' && <path d="M6 17V11a6 6 0 0112 0v6l1.5 2h-15zM10 21h4" />}
      {(name === 'dots' || name === 'more') && (
        <>
          <circle cx="5" cy="12" r="1.4" />
          <circle cx="12" cy="12" r="1.4" />
          <circle cx="19" cy="12" r="1.4" />
        </>
      )}
      {name === 'photo' && (
        <>
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="M4 18l5-5 4 4 3-3 4 4" />
        </>
      )}
      {name === 'file' && (
        <path d="M20 11l-8.5 8.5a5 5 0 01-7-7L13 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L14 7" />
      )}
      {name === 'search' && (
        <>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l5 5" />
        </>
      )}
      {name === 'lib' && <path d="M3 7h6l2 2h10v10H3z" />}
      {name === 'shield' && (
        <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
      )}
      {name === 'guidelines' && (
        <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" />
      )}
      {name === 'ref' && <path d="M20 12a8 8 0 11-2.5-5.8M20 4v5h-5" />}
      {name === 'book' && (
        <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11" />
      )}
      {name === 'uni' && (
        <path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" />
      )}
      {name === 'clock' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      )}
      {name === 'dl' && <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />}
      {name === 'flag' && <path d="M5 4v16M5 5h11l-2 4 2 4H5" />}
      {name === 'trash' && (
        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
      )}
    </svg>
  );
};
