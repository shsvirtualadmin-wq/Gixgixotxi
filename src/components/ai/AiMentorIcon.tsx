import type { CSSProperties } from 'react';

interface AiMentorIconProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/** Boardly's approved AI Mentor mascot. Maintain the SVG wrapper for nav transitions. */
export function AiMentorIcon({ size = 24, className, style }: AiMentorIconProps) {
  return (
    <svg className={className} style={style} width={size} height={size} viewBox="0 0 32 32"
      aria-hidden="true" focusable="false" data-boardly-icon="ai-mentor">
      <image href="/ai/boardly-mentor-robot.webp" x="0" y="0" width="32" height="32" />
    </svg>
  );
}
