import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';

interface AiMentorIconProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

const DashboardMentorIconContext = createContext(false);

/** Opt in only inside the signed-in student shell; public pages keep their existing mark. */
export function DashboardAiMentorIconScope({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return <DashboardMentorIconContext.Provider value={enabled}>{children}</DashboardMentorIconContext.Provider>;
}

/** Boardly's mentor: a graduation cap and a friendly robot face. */
export function AiMentorIcon({ size = 24, className, style }: AiMentorIconProps) {
  const useOutline = useContext(DashboardMentorIconContext);
  return (
    <svg className={className} style={style} width={size} height={size} viewBox="0 0 32 32"
      aria-hidden="true" focusable="false" data-boardly-icon="ai-mentor">
      {useOutline ? (
        <g data-mentor-art="drawn" data-mentor-style="outline" fill="none" stroke="currentColor"
          strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m4 9 12-5 12 5-12 5-12-5Z" />
          <path d="M9 11.1v4.1m14-4.1v4.1M28 9v5" />
          <rect x="6.5" y="15" width="19" height="12" rx="4" />
          <path d="M12 20.5v1m8-1v1" />
        </g>
      ) : (
        <image href="/ai/boardly-mentor-robot.webp" x="0" y="0" width="32" height="32" />
      )}
    </svg>
  );
}
