import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  INTRO_SCENES,
  INTRO_TOTAL_MS,
  SceneLogoReveal,
  easeInOutCubic,
  easeOutCubic,
  preloadIntroAssets,
  renderIntroScene,
  type IntroAspect,
} from './IntroScenes';
import { IntroMusicEngine } from './introMusic';

export type IntroPlayerMode = 'standalone' | 'embed' | 'record';

export interface IntroVideoPlayerProps {
  mode?: IntroPlayerMode;
  aspect?: IntroAspect;
  onAspectChange?: (next: IntroAspect) => void;
  /** External playback gate (e.g. IntersectionObserver >= 50% visible on home page) */
  active?: boolean;
  /** Whether to start playing automatically when active (false under prefers-reduced-motion until user clicks Play) */
  autoPlay?: boolean;
  /** Loop seamlessly after reaching the end (true for embed/standalone, false for record) */
  loop?: boolean;
  /** Show static poster frame until playback starts */
  showPosterUntilStarted?: boolean;
  /** Optional className for outer stage wrapper */
  className?: string;
}

const CROSSFADE_MS = 550;
const LOOP_CROSSFADE_MS = 680;
const AMBIENT_LOOP_MS = 9600;

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function findSceneAt(elapsedMs: number): { index: number; localMs: number } {
  const clamped = Math.max(0, Math.min(elapsedMs, INTRO_TOTAL_MS - 1));
  for (let i = 0; i < INTRO_SCENES.length; i++) {
    const sc = INTRO_SCENES[i];
    if (clamped < sc.startMs + sc.durationMs || i === INTRO_SCENES.length - 1) {
      return { index: i, localMs: Math.max(0, clamped - sc.startMs) };
    }
  }
  return { index: 0, localMs: 0 };
}

/**
 * Static dark poster frame matching Scene 1 exactly so the reserved 16:9 home slot
 * never flashes white or shows a spinner before lazy playback starts.
 */
export const IntroPosterFrame: React.FC<{
  aspect?: IntroAspect;
  showPlayButton?: boolean;
  onPlayClick?: () => void;
}> = React.memo(({ aspect = '16:9', showPlayButton = false, onPlayClick }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const virtualW = aspect === '16:9' ? 820 : 405;
  const virtualH = aspect === '16:9' ? 461.25 : 720;
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / virtualW);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [virtualW]);

  return (
    <div
      ref={hostRef}
      className="relative w-full h-full overflow-hidden bg-[#08080A] select-none"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 60% at 22% 18%, color-mix(in_srgb,var(--bodi-accent)_14%,transparent) 0%, rgba(8, 8, 10, 0) 72%), radial-gradient(50% 50% at 82% 82%, rgba(255, 255, 255, 0.04) 0%, rgba(8, 8, 10, 0) 70%)',
        }}
      />
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          width: `${virtualW}px`,
          height: `${virtualH}px`,
          transform: `scale(${scale})`,
        }}
      >
        <SceneLogoReveal localMs={2400} aspect={aspect} />
      </div>

      {showPlayButton && onPlayClick && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/25">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlayClick();
            }}
            aria-label="Play Boardly intro video"
            className="inline-flex items-center gap-2 rounded-full bg-accent hover:bg-accent-hover text-white px-5 py-2.5 text-sm font-semibold shadow-[0_10px_28px_-6px_color-mix(in_srgb,var(--bodi-accent)_75%,transparent)] transition-transform active:scale-95 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>Play</span>
          </button>
        </div>
      )}
    </div>
  );
});

export const IntroVideoPlayer: React.FC<IntroVideoPlayerProps> = ({
  mode = 'standalone',
  aspect = '16:9',
  onAspectChange,
  active = true,
  autoPlay = true,
  loop = mode !== 'record',
  showPosterUntilStarted = false,
  className = '',
}) => {
  const isRecord = mode === 'record';
  const isEmbed = mode === 'embed';
  const isStandalone = mode === 'standalone';

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const musicRef = useRef<IntroMusicEngine | null>(null);

  const [assetsReady, setAssetsReady] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [ambientMs, setAmbientMs] = useState(0);
  const [hasStarted, setHasStarted] = useState<boolean>(() => autoPlay && active && !showPosterUntilStarted);
  const [userPaused, setUserPaused] = useState<boolean>(() => !autoPlay);
  const [finishedOnce, setFinishedOnce] = useState(false);
  const [muted, setMuted] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hasLooped, setHasLooped] = useState(false);

  const virtualW = aspect === '16:9' ? 820 : 405;
  const virtualH = aspect === '16:9' ? 461.25 : 720;
  const [scale, setScale] = useState(1);

  // Preload KaTeX + fonts up front so nothing pops in mid-scene
  useEffect(() => {
    let mounted = true;
    void preloadIntroAssets().then(() => {
      if (mounted) setAssetsReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Measure container width -> exact GPU transform scale (zero text clipping or CLS)
  useEffect(() => {
    const el = stageBoxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / virtualW);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [virtualW]);

  // Auto-start when becoming active (unless paused by user or reduced-motion waiting for click)
  useEffect(() => {
    if (active && autoPlay && !userPaused) {
      setHasStarted(true);
    }
  }, [active, autoPlay, userPaused]);

  const isActuallyPlaying = active && hasStarted && !userPaused && !finishedOnce;

  // Web Audio soft ambient soundtrack (strictly disabled in record mode)
  useEffect(() => {
    if (isRecord) return;
    if (!musicRef.current) {
      musicRef.current = new IntroMusicEngine();
    }
    musicRef.current.setState(isActuallyPlaying, muted);
  }, [isActuallyPlaying, muted, isRecord]);

  useEffect(() => {
    return () => {
      musicRef.current?.dispose();
      musicRef.current = null;
    };
  }, []);

  // Continuous 60fps requestAnimationFrame timeline + seamless 9.6s ambient clock
  useEffect(() => {
    if (!isActuallyPlaying) return;
    let rafId = 0;
    let lastTs: number | null = null;

    const tick = (nowTs: number) => {
      if (lastTs === null) {
        lastTs = nowTs;
      }
      const dt = Math.min(80, Math.max(0, nowTs - lastTs));
      lastTs = nowTs;

      setAmbientMs((prev) => (prev + dt) % AMBIENT_LOOP_MS);
      setElapsedMs((prev) => {
        const next = prev + dt;
        if (next >= INTRO_TOTAL_MS) {
          if (loop) {
            setHasLooped(true);
            return next - INTRO_TOTAL_MS;
          }
          setFinishedOnce(true);
          return INTRO_TOTAL_MS;
        }
        return next;
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isActuallyPlaying, loop]);

  // Track fullscreen changes + unlock screen orientation when exiting fullscreen
  useEffect(() => {
    const onFsChange = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement;
      const activeFs = Boolean(fsEl && stageWrapRef.current && fsEl === stageWrapRef.current);
      setIsFullscreen(activeFs);
      if (!activeFs) {
        try {
          (
            screen.orientation as ScreenOrientation & { unlock?: () => void }
          )?.unlock?.();
        } catch {
          // ignore
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (isRecord) return;
    if (!hasStarted) {
      setHasStarted(true);
      setUserPaused(false);
      setFinishedOnce(false);
      return;
    }
    if (finishedOnce) {
      setElapsedMs(0);
      setHasLooped(false);
      setFinishedOnce(false);
      setUserPaused(false);
      musicRef.current?.reset();
      return;
    }
    setUserPaused((prev) => !prev);
  }, [isRecord, hasStarted, finishedOnce]);

  const handleReplay = useCallback(() => {
    setElapsedMs(0);
    setHasLooped(false);
    setFinishedOnce(false);
    setHasStarted(true);
    setUserPaused(false);
    musicRef.current?.reset();
  }, []);

  const handleToggleMute = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isRecord) return;
      setMuted((prev) => !prev);
    },
    [isRecord]
  );

  const handleToggleFullscreen = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    const target = stageWrapRef.current;
    if (!target) return;

    const fsEl =
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element | null })
        .webkitFullscreenElement;

    try {
      if (fsEl) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else {
          await (
            document as Document & { webkitExitFullscreen?: () => Promise<void> }
          ).webkitExitFullscreen?.();
        }
      } else {
        if (target.requestFullscreen) {
          await target.requestFullscreen();
        } else {
          await (
            target as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }
          ).webkitRequestFullscreen?.();
        }
        // Request landscape orientation on mobile fullscreen
        try {
          await (
            screen.orientation as ScreenOrientation & {
              lock?: (orientation: string) => Promise<void>;
            }
          )?.lock?.('landscape');
        } catch {
          // Orientation lock is optional and only permitted on mobile fullscreen contexts
        }
      }
    } catch {
      // ignore fullscreen denial
    }
  }, []);

  const handleProgressSeek = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const bar = progressBarRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setElapsedMs(ratio * INTRO_TOTAL_MS);
    setHasLooped(false);
    setFinishedOnce(false);
    setHasStarted(true);
  }, []);

  // Compute active scene, outgoing crossfade scene, and continuous ambient coordinates
  const sceneState = useMemo(() => {
    const { index, localMs } = findSceneAt(elapsedMs);
    const currentScene = INTRO_SCENES[index];

    const isLoopCrossfade = loop && hasLooped && index === 0 && localMs < LOOP_CROSSFADE_MS;
    const isNormalCrossfade = index > 0 && localMs < CROSSFADE_MS;

    let incomingOpacity = 1;
    let incomingScale = 1;
    let outgoingScene: (typeof INTRO_SCENES)[number] | null = null;
    let outgoingOpacity = 0;
    let outgoingScale = 1;

    if (isLoopCrossfade) {
      const p = easeInOutCubic(localMs / LOOP_CROSSFADE_MS);
      incomingOpacity = p;
      incomingScale = 0.985 + p * 0.015;
      outgoingScene = INTRO_SCENES[INTRO_SCENES.length - 1];
      outgoingOpacity = 1 - p;
      outgoingScale = 1 + p * 0.015;
    } else if (isNormalCrossfade) {
      const p = easeInOutCubic(localMs / CROSSFADE_MS);
      incomingOpacity = p;
      incomingScale = 0.988 + p * 0.012;
      outgoingScene = INTRO_SCENES[index - 1];
      outgoingOpacity = 1 - p;
      outgoingScale = 1 + p * 0.012;
    } else if (index === 0 && !hasLooped && localMs < 420) {
      incomingOpacity = easeOutCubic(localMs / 420);
    }

    return {
      index,
      localMs,
      currentScene,
      incomingOpacity,
      incomingScale,
      outgoingScene,
      outgoingOpacity,
      outgoingScale,
    };
  }, [elapsedMs, hasLooped, loop]);

  // Continuous 9.6-second sinusoidal ambient background drift (zero seam at loop point)
  const theta = (ambientMs / AMBIENT_LOOP_MS) * Math.PI * 2;
  const orb1X = Math.sin(theta) * 28;
  const orb1Y = Math.cos(theta) * 18;
  const orb2X = Math.cos(theta) * -24;
  const orb2Y = Math.sin(theta) * -16;

  const progressPct = Math.min(100, (elapsedMs / INTRO_TOTAL_MS) * 100);
  const showStaticPoster = showPosterUntilStarted && !hasStarted;

  return (
    <div
      ref={stageWrapRef}
      data-intro-ready={assetsReady ? '1' : '0'}
      className={`w-full flex flex-col items-center justify-center ${
        isFullscreen ? 'bg-[#08080A] p-0' : ''
      } ${className}`}
    >
      {/* Fixed-ratio Stage Frame */}
      <div
        ref={stageBoxRef}
        onClick={handleTogglePlay}
        role={isRecord ? undefined : 'button'}
        tabIndex={isRecord ? undefined : 0}
        aria-label={
          isRecord
            ? undefined
            : isActuallyPlaying
            ? 'Pause Boardly intro video'
            : 'Play Boardly intro video'
        }
        onKeyDown={(e) => {
          if (isRecord) return;
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            handleTogglePlay();
          }
        }}
        className={`relative w-full overflow-hidden bg-[#08080A] select-none outline-none focus-visible:ring-2 focus-visible:ring-accent ${
          isFullscreen
            ? 'w-full h-full max-w-full max-h-full aspect-video'
            : aspect === '16:9'
            ? 'aspect-video'
            : 'aspect-[9/16]'
        } ${
          isRecord || isFullscreen
            ? 'rounded-none border-0'
            : 'rounded-[24px] border border-white/10 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.75)]'
        } ${isRecord ? 'cursor-none' : 'cursor-pointer'}`}
      >
        {showStaticPoster ? (
          <IntroPosterFrame
            aspect={aspect}
            showPlayButton={!autoPlay}
            onPlayClick={handleTogglePlay}
          />
        ) : (
          <>
            {/* Seamless 9.6-second ambient background */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              <div
                className="absolute -top-[20%] -left-[12%] w-[62%] h-[68%] rounded-full blur-3xl will-change-transform"
                style={{
                  background:
                    'radial-gradient(circle, color-mix(in_srgb,var(--bodi-accent)_16%,transparent) 0%, color-mix(in_srgb,var(--bodi-accent)_0%,transparent) 70%)',
                  transform: `translate3d(${orb1X}px, ${orb1Y}px, 0)`,
                }}
              />
              <div
                className="absolute -bottom-[22%] -right-[14%] w-[56%] h-[62%] rounded-full blur-3xl will-change-transform"
                style={{
                  background:
                    'radial-gradient(circle, rgba(255, 255, 255, 0.055) 0%, rgba(255, 255, 255, 0) 70%)',
                  transform: `translate3d(${orb2X}px, ${orb2Y}px, 0)`,
                }}
              />
              <div
                className="absolute inset-0 opacity-[0.045]"
                style={{
                  backgroundImage:
                    'radial-gradient(rgba(255,255,255,0.75) 1px, transparent 1px)',
                  backgroundSize: '26px 26px',
                }}
              />
            </div>

            {/* Scaled virtual stage for zero clipping across mobile & desktop */}
            <div
              className="absolute top-0 left-0 origin-top-left"
              style={{
                width: `${virtualW}px`,
                height: `${virtualH}px`,
                transform: `scale(${scale})`,
              }}
            >
              {sceneState.outgoingScene && sceneState.outgoingOpacity > 0.005 && (
                <div
                  className="absolute inset-0 will-change-transform"
                  style={{
                    opacity: sceneState.outgoingOpacity,
                    transform: `scale(${sceneState.outgoingScale})`,
                  }}
                >
                  {renderIntroScene(
                    sceneState.outgoingScene.id,
                    sceneState.outgoingScene.durationMs,
                    aspect
                  )}
                </div>
              )}

              <div
                className="absolute inset-0 will-change-transform"
                style={{
                  opacity: sceneState.incomingOpacity,
                  transform: `scale(${sceneState.incomingScale})`,
                }}
              >
                {renderIntroScene(sceneState.currentScene.id, sceneState.localMs, aspect)}
              </div>
            </div>

            {/* Subtle centered Play icon only when explicitly paused by tap in embed/standalone */}
            {!isRecord && userPaused && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 transition-opacity">
                <span className="w-12 h-12 rounded-full bg-[#08080A]/80 border border-white/15 flex items-center justify-center text-white backdrop-blur-sm">
                  <Play className="w-5 h-5 fill-current translate-x-0.5" aria-hidden="true" />
                </span>
              </div>
            )}

            {/* Embed mode corner controls ONLY: small mute/unmute + fullscreen */}
            {isEmbed && (
              <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={muted ? 'Unmute intro music' : 'Mute intro music'}
                  className="w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white/90 hover:text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                >
                  {muted ? (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => void handleToggleFullscreen(e)}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Open fullscreen'}
                  className="w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white/90 hover:text-white flex items-center justify-center backdrop-blur-sm transition-colors cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Standalone Controls Bar (never rendered in ?embed=1 or ?record=1) */}
      {isStandalone && !isFullscreen && (
        <div className="w-full mt-4 space-y-2.5">
          {/* Thin clickable progress bar */}
          <div
            ref={progressBarRef}
            onClick={handleProgressSeek}
            role="slider"
            aria-label="Intro video progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(INTRO_TOTAL_MS / 1000)}
            aria-valuenow={Math.round(elapsedMs / 1000)}
            tabIndex={0}
            className="w-full h-2 rounded-full bg-white/10 overflow-hidden cursor-pointer group"
          >
            <div
              className="h-full bg-accent rounded-full transition-none"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {isActuallyPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Play</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleReplay}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full border border-white/15 bg-[#121216] hover:bg-[#191920] text-white/90 text-xs font-semibold transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Replay</span>
              </button>

              <span
                className="text-xs text-white/55 tabular-nums pl-1"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {formatClock(elapsedMs)} / {formatClock(INTRO_TOTAL_MS)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {onAspectChange && (
                <div
                  className="inline-flex items-center rounded-full border border-white/15 bg-[#121216] p-0.5"
                  role="group"
                  aria-label="Aspect ratio"
                >
                  <button
                    type="button"
                    onClick={() => onAspectChange('16:9')}
                    aria-pressed={aspect === '16:9'}
                    className={`min-h-[32px] px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      aspect === '16:9'
                        ? 'bg-white text-[#08080A]'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    16:9
                  </button>
                  <button
                    type="button"
                    onClick={() => onAspectChange('9:16')}
                    aria-pressed={aspect === '9:16'}
                    className={`min-h-[32px] px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      aspect === '9:16'
                        ? 'bg-white text-[#08080A]'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    9:16
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Unmute music' : 'Mute music'}
                className="w-9 h-9 rounded-full border border-white/15 bg-[#121216] hover:bg-[#191920] text-white/85 flex items-center justify-center transition-colors cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => void handleToggleFullscreen(e)}
                aria-label="Fullscreen"
                className="w-9 h-9 rounded-full border border-white/15 bg-[#121216] hover:bg-[#191920] text-white/85 flex items-center justify-center transition-colors cursor-pointer"
              >
                <Maximize2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default IntroVideoPlayer;
