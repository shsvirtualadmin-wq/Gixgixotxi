import React from 'react';

export interface CustomizeCapIconProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
}

/**
 * Custom Boardly Customize icon:
 * Graduation cap with a small sliders badge in the bottom-right corner.
 * Designed on a 24x24 grid with rounded stroke caps/joins matching Lucide settings icons.
 */
export const CustomizeCapIcon: React.FC<CustomizeCapIconProps> = ({
  size = 24,
  className,
  strokeWidth = 1.9,
  ...props
}) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      {/* Graduation cap mortarboard diamond */}
      <path d="M2.5 8.5 11 4.5l8.5 4L11 12.5 2.5 8.5Z" />
      {/* Left tassel */}
      <path d="M4.5 9.7v4.3" />
      {/* Cap crown (open on bottom-right to make space for sliders badge) */}
      <path d="M6.75 10.6v4.1c0 1.35 1.9 2.3 4.25 2.3" />
      {/* Small sliders badge in bottom-right corner */}
      <path d="M14 16h2.2" />
      <circle cx="17.8" cy="16" r="1.4" />
      <path d="M19.4 16H21.5" />
      <path d="M14 20h4.2" />
      <circle cx="19.8" cy="20" r="1.4" />
      <path d="M21.2 20h.3" />
    </svg>
  );
};
