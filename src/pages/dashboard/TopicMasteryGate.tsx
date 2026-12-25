import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Lock } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { hasTopicMastery } from '@/utils/topicMastery';
import './topicMastery.css';

export function TopicMasteryGate({ children }: { children: ReactNode }) {
  const { user, isGuest, authStatus } = useAuth();
  const plan = useEffectivePlan();
  if (authStatus === 'loading' || (user && !isGuest && plan.loading)) {
    return <main className="mastery-page"><p role="status">Checking your access…</p></main>;
  }
  if (user && !isGuest && plan.planLoaded && hasTopicMastery(plan.plan)) {
    return <>{children}</>;
  }
  return <main className="mastery-page"><section className="mastery-locked">
    <div className="mastery-lock-icon"><Lock size={24}/></div>
    <span className="mastery-badge">PRO &amp; MAX</span>
    <h1>Topic Mastery</h1>
    <p>Practice by chapter and explore the complete chapter bank with correct answers and worked explanations.</p>
    <div className="mastery-locked-feature"><BookOpen size={20}/> Chapter-wise study and targeted practice</div>
    {plan.status === 'error' && user && !isGuest
      ? <button type="button" className="mastery-primary" onClick={()=>void plan.refreshPlanStatus()}>Check my plan</button>
      : <Link className="mastery-primary" to={!user || isGuest ? '/login' : '/pricing'}>{!user || isGuest ? 'Sign in' : 'View Pro and Max plans'}</Link>}
    <Link className="mastery-secondary" to="/dashboard/practice">Continue regular practice</Link>
  </section></main>;
}
