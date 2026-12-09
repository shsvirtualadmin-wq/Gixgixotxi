import { useCallback } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { PageMeta } from '@/components/ui/PageMeta';
import { AiMentorsOverlay } from '@/components/ai/AiMentorsOverlay';
import { AiErrorBoundary } from '@/components/ai/AiErrorBoundary';
import { readPracticeMentorHandoff } from '@/components/ai/practiceMentorHandoff';
import { resolveMentorIdFromParam } from '@/utils/aiMentorsLogic';
import { navigateToParentRoute } from '@/utils/navigationParentMap';

export function AiMentorsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const practice = readPracticeMentorHandoff(location.state);
  const returnTo = practice?.returnTo;
  const initialMentor = practice ? 0 : resolveMentorIdFromParam(searchParams.get('mentor'));
  const initialPrompt = practice?.draft ?? (searchParams.get('prompt') || '').trim();

  const handleClose = useCallback(() => {
    if (returnTo) navigate(returnTo, { replace: true });
    else navigateToParentRoute(navigate, location.pathname, { fallbackHome: '/dashboard' });
  }, [navigate, location.pathname, returnTo]);

  return (
    <>
      <PageMeta
        title="AI Mentors — Boardly"
        description="Chat with Noor, Zain, Sehar, Hamza, Mahnoor, and Aisha — your Boardly AI Mentors."
        noindex={true}
      />
      <AiErrorBoundary scope="chat" onClose={handleClose}>
        <AiMentorsOverlay
          key={practice ? location.key : 'mentor-chat'}
          initialMentor={initialMentor}
          initialDepth={practice ? 0 : undefined}
          initialPrompt={initialPrompt || undefined}
          onClose={handleClose}
        />
      </AiErrorBoundary>
    </>
  );
}

export default AiMentorsPage;
