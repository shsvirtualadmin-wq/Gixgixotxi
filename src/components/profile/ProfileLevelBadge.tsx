import { Lock } from 'lucide-react';
import { profileLevels, type ProfileLevelSummary } from '@/lib/profileLevels';
import './profileLevelBadge.css';

export function ProfileLevelShield({ level, animated = false, size = 38, decorative = false, lazy = false }: {
  level: number; animated?: boolean; size?: number; decorative?: boolean; lazy?: boolean;
}) {
  const badge = profileLevels[level - 1] || profileLevels[0];
  return (
    <img
      key={badge.level}
      className={animated ? 'profile-level-shield profile-level-shield--motion' : 'profile-level-shield'}
      src={`/profile-levels/${badge.asset}.svg`}
      width={size}
      height={Math.round(size * 112 / 120)}
      decoding="async"
      loading={lazy ? 'lazy' : 'eager'}
      alt={decorative ? '' : `Level ${badge.level}: ${badge.name}`}
      title={decorative ? undefined : `Level ${badge.level}: ${badge.name}`}
    />
  );
}

export function ProfileCurrentLevel({ level }: { level: number }) {
  const badge = profileLevels[level - 1];
  if (!badge) return null;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <ProfileLevelShield level={badge.level} size={42} decorative />
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[var(--text-muted)]">Current level</p>
        <h3 className="break-words text-base font-bold text-[var(--text)]">{badge.name} · Level {badge.level}</h3>
      </div>
    </div>
  );
}

function LevelMeter({ label, value, goal }: { label: string; value: number; goal: number }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-baseline gap-1 justify-between flex-wrap text-xs text-[var(--text-muted)]">
        <span>{label}</span><span className="font-semibold tabular-nums">{Math.min(value, goal)} / {goal}</span>
      </div>
      <progress className="profile-level-meter" value={Math.min(value, goal)} max={goal} aria-label={label} />
    </div>
  );
}

export function ProfileLevelCollection({ progress }: { progress: ProfileLevelSummary | null }) {
  const badge = profileLevels[(progress?.level ?? 1) - 1] || profileLevels[0];
  const next = profileLevels.find((candidate) => candidate.level === badge.level + 1);
  const solved = progress?.solved ?? 0;
  const posts = progress?.posts ?? 0;
  return (
    <section aria-label="Level badges" className="rounded-[24px] bg-[var(--card)] border border-[var(--border)] px-4 py-5 sm:px-6">
      {progress ? <ProfileCurrentLevel level={progress.level} /> : <h3 className="font-bold text-[var(--text)]">Level badges</h3>}
      <p className="mt-2 text-xs text-[var(--text-muted)]" role="status">
        {progress
          ? (next ? `Next: ${next.name}. Badges unlock automatically.` : 'All level badges unlocked.')
          : 'Badge progress not available yet. Badges unlock automatically.'}
      </p>
      {progress && next && (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <LevelMeter label="Unique MCQs solved" value={solved} goal={next.mcqs} />
          <LevelMeter label="Public Commons posts" value={posts} goal={next.posts} />
        </div>
      )}
      <ul className="mt-5 grid grid-flow-col auto-cols-[8rem] overflow-x-auto snap-x pb-2 gap-2.5">
        {profileLevels.map((milestone) => {
          const earned = !!progress && milestone.level <= badge.level;
          return (
            <li className="snap-start min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2 text-center" key={milestone.level}>
              <div className="relative mx-auto grid w-12 place-items-center">
                <span className={earned ? '' : 'profile-level-locked'}><ProfileLevelShield decorative level={milestone.level} size={48} lazy /></span>
                {progress && !earned && <Lock className="absolute -bottom-0.5 end-0 rounded-full bg-[var(--card)] p-0.5 text-[var(--text-muted)]" size={15} aria-hidden="true" />}
              </div>
              <p className="mt-1 text-[11px] font-bold leading-tight text-[var(--text)]">{milestone.name}</p>
              <p className="mt-1 text-[10px] leading-tight text-[var(--text-muted)]">
                {earned ? 'Earned' : `${milestone.mcqs} MCQs · ${milestone.posts} ${milestone.posts === 1 ? 'post' : 'posts'}`}
              </p>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[11px] text-[var(--text-muted)]">Counts correct answers from eligible submitted tests and original public posts.</p>
    </section>
  );
}
