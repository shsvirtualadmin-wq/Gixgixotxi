import { Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';

export function IntelligenceShortcut({ admin = false }: { admin?: boolean }) {
  return (
    <Link className="bai-intelligence-shortcut" to="/intelligence?from=mentors">
      <Sparkles size={19} aria-hidden="true" className="bai-intelligence-icon" />
      <span className="bai-intelligence-copy">
        <strong>Boardly Intelligence</strong>
        <span>{admin ? 'Open the six-assistant private lab' : 'Six new assistants · Coming Soon'}</span>
      </span>
      <span aria-hidden="true" className="bai-intelligence-arrow">›</span>
    </Link>
  );
}
