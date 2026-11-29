import React from 'react';

export type ChatIconName =
  | 'search'
  | 'inbox'
  | 'sun'
  | 'moon'
  | 'back'
  | 'phone'
  | 'video'
  | 'cam'
  | 'img'
  | 'stk'
  | 'plus'
  | 'mic'
  | 'send'
  | 'user'
  | 'bell'
  | 'boff'
  | 'dots'
  | 'lock'
  | 'clock'
  | 'nick'
  | 'grp'
  | 'shield'
  | 'ban'
  | 'flag'
  | 'rst'
  | 'x'
  | 'up'
  | 'dn'
  | 'down'
  | 'file'
  | 'compass'
  | 'heroShield'
  | 'heroBlock'
  | 'heroFlag'
  | 'heroMute'
  | 'info';

interface ChatIconProps {
  name: ChatIconName;
  size?: number;
  className?: string;
}

export const ChatIcon: React.FC<ChatIconProps> = ({ name, size = 20, className = '' }) => {
  const paths = (): React.ReactNode => {
    switch (name) {
      case 'search':
        return (
          <>
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </>
        );
      case 'inbox':
        return <path d="M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5" />;
      case 'sun':
        return (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
          </>
        );
      case 'moon':
        return <path d="M20 14A8 8 0 0110 4a8 8 0 1010 10z" />;
      case 'back':
        return <path d="M15 5l-7 7 7 7" />;
      case 'phone':
        return <path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z" />;
      case 'video':
        return (
          <>
            <rect x="3" y="6" width="13" height="12" rx="3" />
            <path d="M16 10l5-3v10l-5-3" />
          </>
        );
      case 'cam':
        return (
          <>
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </>
        );
      case 'img':
        return (
          <>
            <rect x="4" y="4" width="16" height="16" rx="3" />
            <circle cx="9" cy="10" r="1.5" />
            <path d="M4 17l5-5 4 4 3-3 4 4" />
          </>
        );
      case 'stk':
        return (
          <path d="M20 12a8 8 0 11-8-8h1a7 7 0 007 7zM9 10h.01M14 10h.01M9 14c1 1.5 4 1.5 5 0" />
        );
      case 'plus':
        return <path d="M12 5v14M5 12h14" />;
      case 'mic':
        return (
          <>
            <rect x="9" y="3" width="6" height="12" rx="3" />
            <path d="M5 11a7 7 0 0014 0M12 18v3" />
          </>
        );
      case 'send':
        return <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />;
      case 'user':
        return (
          <>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21a8 8 0 0116 0" />
          </>
        );
      case 'bell':
        return <path d="M6 17V11a6 6 0 1112 0v6l2 2H4zM10 21h4" />;
      case 'boff':
        return <path d="M6 17V11a6 6 0 019-5M18 11v6l2 2H4M10 21h4M3 3l18 18" />;
      case 'dots':
        return (
          <>
            <circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none" />
            <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
            <circle cx="19" cy="12" r="1.3" fill="currentColor" stroke="none" />
          </>
        );
      case 'lock':
        return (
          <>
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V8a4 4 0 018 0v3" />
          </>
        );
      case 'clock':
        return (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </>
        );
      case 'nick':
        return (
          <>
            <circle cx="10" cy="8" r="4" />
            <path d="M3 21a7 7 0 017-6M15 21l3-7 3 7M16 19h4" />
          </>
        );
      case 'grp':
        return (
          <>
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20a6.5 6.5 0 0113 0M19 8v6M16 11h6" />
          </>
        );
      case 'shield':
        return <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />;
      case 'ban':
        return (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M5.6 5.6l12.8 12.8" />
          </>
        );
      case 'flag':
        return <path d="M5 21V4h12l-2 4 2 4H5" />;
      case 'rst':
        return (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M8 12h8" />
          </>
        );
      case 'x':
        return <path d="M6 6l12 12M18 6L6 18" />;
      case 'up':
        return <path d="M6 15l6-6 6 6" />;
      case 'dn':
      case 'down':
        return <path d="M6 9l6 6 6-6" />;
      case 'file':
        return <path d="M6 3h8l4 4v14H6zM14 3v4h4" />;
      case 'compass':
        return (
          <>
            <circle cx="12" cy="12" r="9" />
            <polygon points="15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5" />
          </>
        );
      case 'heroShield':
        return (
          <>
            <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
            <path d="M9 12l2 2 4-4" />
          </>
        );
      case 'heroBlock':
        return (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M5.6 5.6l12.8 12.8" />
          </>
        );
      case 'heroFlag':
        return <path d="M5 21V4M5 4h11l-2 4 2 4H5" />;
      case 'heroMute':
        return (
          <path d="M6 8a6 6 0 0112 0c0 6 2 7 2 7H4s2-1 2-7M10 19a2 2 0 004 0M3 3l18 18" />
        );
      case 'info':
        return (
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 16v-4" />
            <circle cx="12" cy="8" r="0.8" fill="currentColor" stroke="none" />
          </>
        );
      default:
        return null;
    }
  };

  return (
    <svg
      className={`msg-i ${className}`.trim()}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
    >
      {paths()}
    </svg>
  );
};
