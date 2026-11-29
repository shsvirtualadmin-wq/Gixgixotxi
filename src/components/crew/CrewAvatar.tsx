import React from 'react';
import { MatrixAvatar } from '@/lib/matrixAvatars';
import { getDefaultAvatar, isValidAvatar, type MatrixAvatarVariant } from '@/lib/matrixAvatarsData';

interface CrewPresetAvatarProps {
  seed: string;
  avatarKey?: string | null;
  avatarVariant?: MatrixAvatarVariant | string | null;
  size?: number;
  className?: string;
}

/**
 * Renders ONLY pre-built dot-matrix preset avatars for Crew users & Crew logos.
 * Zero user image uploads or external photo URLs.
 */
export const CrewPresetAvatar: React.FC<CrewPresetAvatarProps> = React.memo(
  ({ seed, avatarKey, avatarVariant, size = 44, className = '' }) => {
    const fallback = getDefaultAvatar(seed || 'boardly');
    const resolvedKey = avatarKey && isValidAvatar(avatarKey) ? avatarKey : fallback.key;
    const resolvedVariant: MatrixAvatarVariant =
      avatarVariant === 'red-on-black' ||
      avatarVariant === 'white-on-black' ||
      avatarVariant === 'black-on-white' ||
      avatarVariant === 'black-on-red' ||
      avatarVariant === 'white-on-red'
        ? avatarVariant
        : fallback.variant;

    return (
      <div
        className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ${className}`}
        style={{ width: size, height: size }}
      >
        <MatrixAvatar
          seed={seed}
          avatarKey={resolvedKey}
          variant={resolvedVariant}
          size={size}
          className="rounded-full"
        />
      </div>
    );
  }
);

export default CrewPresetAvatar;
