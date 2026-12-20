import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';

interface AiMentorIconProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

const DashboardMascotContext = createContext(false);

/** Opt in only inside the signed-in student shell; public pages keep their existing mark. */
export function DashboardAiMentorIconScope({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return <DashboardMascotContext.Provider value={enabled}>{children}</DashboardMascotContext.Provider>;
}

/** Boardly's mentor: a graduation cap, a rounded robot face, and smiling eyes. */
export function AiMentorIcon({ size = 24, className, style }: AiMentorIconProps) {
  const useDrawnMascot = useContext(DashboardMascotContext);
  return (
    <svg className={className} style={style} width={size} height={size} viewBox="0 0 32 32"
      aria-hidden="true" focusable="false" data-boardly-icon="ai-mentor">
      {useDrawnMascot ? (
        <g data-mentor-art="drawn">
          <path d="M7.3 10.8v4.1c2.1-1.8 5.3-2.5 8.7-2.5s6.6.7 8.7 2.5v-4.1L16 6.9l-8.7 3.9Z" fill="#7C2455" />
          <path d="M4.3 19a2.6 2.6 0 0 1 2.6-2.6h18.2a2.6 2.6 0 0 1 2.6 2.6v3.2a2.6 2.6 0 0 1-2.6 2.6H6.9a2.6 2.6 0 0 1-2.6-2.6V19Z" fill="#A52C67" />
          <path d="M9.4 14.2h13.2a4.5 4.5 0 0 1 4.5 4.5v4.8a4.5 4.5 0 0 1-4.5 4.5h-8.9l-3.4 2.2v-2.2h-.9a4.5 4.5 0 0 1-4.5-4.5v-4.8a4.5 4.5 0 0 1 4.5-4.5Z" fill="#FDF5FF" stroke="#8D64AD" strokeWidth="1.15" strokeLinejoin="round" />
          <rect x="7.5" y="16.8" width="17" height="8.8" rx="3.2" fill="#221333" />
          <path d="M10.9 21.6a1.9 1.9 0 0 1 3.5 0m3.2 0a1.9 1.9 0 0 1 3.5 0" fill="none" stroke="#F7D6FF" strokeWidth="1.45" strokeLinecap="round" />
          <path d="M2.4 8.9 15.3 2a1.5 1.5 0 0 1 1.4 0l12.9 6.9c.7.4.7 1.3 0 1.7l-3.2 1.7L16 7.9 5.6 12.3l-3.2-1.7c-.7-.4-.7-1.3 0-1.7Z" fill="#A72861" stroke="#6D204F" strokeWidth="1" strokeLinejoin="round" />
          <path d="m7.3 8.8 8.7-4.6 8.7 4.6" fill="none" stroke="#EF88B7" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M27.4 10.5v5.7" stroke="#A72861" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="27.4" cy="16.5" r="1.15" fill="#D94C86" />
        </g>
      ) : (
        <image href="/ai/boardly-mentor-robot.webp" x="0" y="0" width="32" height="32" />
      )}
    </svg>
  );
}
