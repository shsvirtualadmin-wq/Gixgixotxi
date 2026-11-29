import React from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import type { PlanTier } from '@/lib/planTier';

interface PlusUpgradeSheetProps {
  open: boolean;
  currentPlan: PlanTier;
  onClose: () => void;
}

const PLAN_ITEMS: Array<{ id: PlanTier; label: string }> = [
  { id: 'free', label: 'Free' },
  { id: 'pro', label: 'Pro' },
  { id: 'plus', label: 'Plus' },
];

export const PlusUpgradeSheet: React.FC<PlusUpgradeSheetProps> = ({
  open,
  currentPlan,
  onClose,
}) => {
  const navigate = useNavigate();

  if (!open) return null;

  const content = (
    <div
      className="crw-portal crw-ov"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="crw-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Upgrade to Plus"
      >
        <div className="crw-grab" />
        <span className="crw-plb crw-raise" style={{ '--c': '#e6a800' } as React.CSSProperties}>
          PLUS
        </span>
        <h2 style={{ marginTop: 10 }}>Custom GIFs are a Plus feature</h2>
        <p className="crw-note" style={{ margin: '0 0 10px' }}>
          Make your own GIFs, draw frame-by-frame animations, or upload one, then send it in your crew chat.
        </p>

        <div className="crw-pcs">
          {PLAN_ITEMS.map((item) => {
            const isCur = item.id === currentPlan;
            const isGold = item.id === 'plus';
            return (
              <div
                key={item.id}
                className={`crw-pc${isCur ? ' cur' : ''}${isGold ? ' gold' : ''}`}
              >
                {item.label}
                <small>
                  {isCur ? 'Your plan' : isGold ? 'Custom GIFs' : ''}
                </small>
              </div>
            );
          })}
        </div>

        <ul className="crw-ul">
          <li>Make GIFs with your own text, colour and motion</li>
          <li>Draw multi-frame animations or upload your own GIF files</li>
          <li>Send them in your crew group chat</li>
        </ul>

        <button
          type="button"
          className="crw-pb"
          style={{ width: '100%', marginTop: 16 }}
          onClick={() => {
            onClose();
            navigate('/dashboard/plans#boardly-plus-card');
          }}
        >
          Upgrade to Plus
        </button>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default PlusUpgradeSheet;
