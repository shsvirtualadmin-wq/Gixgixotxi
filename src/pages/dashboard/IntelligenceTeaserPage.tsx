import { Link } from 'react-router-dom';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { PageMeta } from '@/components/ui/PageMeta';
import './intelligenceEntry.css';

const description = 'Six specialized AI assistants. A smarter way to learn, create and explore.';

export default function IntelligenceTeaserPage() {
  const { user, isGuest } = useAuth();
  return (
    <>
      <PageMeta title="Boardly Intelligence" description={description} noindex />
      <main className="bie-canvas">
        <section className="bie-card" aria-labelledby="bie-title">
          <div className="bie-icon" aria-hidden="true"><Sparkles size={26} /></div>
          <div className="bie-kicker">Boardly Intelligence</div>
          <h1 id="bie-title">Coming Soon</h1>
          <p>{description}</p>
          <Link className="bie-back" to={user && !isGuest ? '/dashboard' : '/'}>
            <ArrowLeft size={16} aria-hidden="true" />Back to Boardly
          </Link>
        </section>
      </main>
    </>
  );
}
