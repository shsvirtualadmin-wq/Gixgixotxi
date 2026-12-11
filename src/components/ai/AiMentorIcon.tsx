interface AiMentorIconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  /** Use the surrounding foreground on saturated controls. */
  monochrome?: boolean;
}

/** Boardly's study-chat mark, shared across all AI Mentor entry points. */
export function AiMentorIcon({ size = 24, className, style, monochrome = false }: AiMentorIconProps) {
  return (
    <svg className={className} style={style} width={size} height={size} viewBox="0 0 32 32"
      fill="none" aria-hidden="true" focusable="false" data-boardly-icon="ai-mentor">
      <path d="M22 22.6a4.5 4.5 0 0 0 4-4.5v-2.8M19.2 7H9.5A4.5 4.5 0 0 0 5 11.5v7A4.5 4.5 0 0 0 9.5 23H10v4l5-4h3.1"
        stroke="currentColor" strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14.4 13.7a5.1 5.1 0 0 0-4.7-.9v5.6c1.8-.4 3.4.1 4.7 1.1 1.3-1 2.9-1.5 4.7-1.1v-5.6a5.1 5.1 0 0 0-4.7.9Zm0 0v5.3"
        stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M25.2 3.4q.6 4.3 4.9 4.9-4.3.6-4.9 4.9-.6-4.3-4.9-4.9 4.3-.6 4.9-4.9Z"
        fill={monochrome ? 'currentColor' : 'var(--mentor-spark, var(--accent, currentColor))'} />
    </svg>
  );
}
