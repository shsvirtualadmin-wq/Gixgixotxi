import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PageMeta } from '@/components/ui/PageMeta';
import { IntroVideoPlayer } from '@/components/intro/IntroVideoPlayer';
import type { IntroAspect } from '@/components/intro/IntroScenes';

/**
 * Public /intro video page (no login required).
 * - Default standalone mode: 16:9 with 9:16 toggle, Replay, thin progress bar, Play/Pause, Mute, Fullscreen.
 * - ?record=1: hides all controls, cursor, and scrollbar; plays once from start with music off.
 * - ?embed=1: embed mode with only small mute/unmute and fullscreen corner buttons, muted by default.
 */
export const IntroPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const isRecord = searchParams.get('record') === '1';
  const isEmbed = !isRecord && searchParams.get('embed') === '1';
  const initialRatioParam = searchParams.get('ratio') || searchParams.get('aspect');

  const [aspect, setAspect] = useState<IntroAspect>(
    initialRatioParam === '9:16' || initialRatioParam === 'vertical' ? '9:16' : '16:9'
  );

  // Lock body scrollbar & cursor strictly in ?record=1 or ?embed=1 mode
  useEffect(() => {
    if (!isRecord && !isEmbed) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyBg = document.body.style.background;
    const prevCursor = document.body.style.cursor;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.background = '#08080A';
    if (isRecord) {
      document.body.style.cursor = 'none';
    }

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.background = prevBodyBg;
      document.body.style.cursor = prevCursor;
    };
  }, [isRecord, isEmbed]);

  if (isRecord) {
    return (
      <div className="bah-fullscreen fixed inset-0 w-screen h-[100dvh] bg-[#08080A] overflow-hidden cursor-none flex items-center justify-center">
        <PageMeta
          title="Boardly — Intro Video"
          description="Boardly in 60 seconds — MCQ practice and learning for every student."
          noindex={true}
        />
        <div
          className={
            aspect === '9:16'
              ? 'h-[100dvh] max-w-full aspect-[9/16]'
              : 'w-screen max-h-[100dvh] aspect-video'
          }
        >
          <IntroVideoPlayer mode="record" aspect={aspect} autoPlay loop={false} />
        </div>
      </div>
    );
  }

  if (isEmbed) {
    return (
      <div className="bah-fullscreen fixed inset-0 w-screen h-[100dvh] bg-[#08080A] overflow-hidden flex items-center justify-center">
        <PageMeta
          title="Boardly — Intro Video"
          description="Boardly in 60 seconds — MCQ practice and learning for every student."
          noindex={true}
        />
        <div className="w-full h-full flex items-center justify-center">
          <IntroVideoPlayer mode="embed" aspect={aspect} autoPlay loop={true} />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full bg-[#060608] text-white flex flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
      <PageMeta
        title="Boardly in 60 Seconds — Intro Video"
        description="Watch how Boardly brings FBISE, MDCAT, and TCAT/UET Taxila MCQ practice, Formula Vault, AI Mentor, Commons, and Boardly Arena together."
        canonicalPath="/intro"
      />

      <div
        className={`w-full mx-auto flex flex-col items-center transition-[max-width] duration-300 ${
          aspect === '9:16' ? 'max-w-[400px]' : 'max-w-[960px]'
        }`}
      >
        <div className="w-full flex items-center justify-between gap-3 mb-4">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-white/65 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Boardly</span>
          </Link>

          <span className="text-xs font-medium text-white/50">
            Watch: Boardly in 60 seconds
          </span>
        </div>

        <IntroVideoPlayer
          mode="standalone"
          aspect={aspect}
          onAspectChange={setAspect}
          autoPlay={true}
          loop={true}
        />
      </div>
    </div>
  );
};

export default IntroPage;
