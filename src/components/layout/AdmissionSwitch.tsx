import '../../pages/aggregateCalculator.css';
import { useLocation, useSearchParams } from 'react-router-dom';
import { admissionTracks } from '@/constants/admissionAggregates';

export function AdmissionSwitch() {
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const id = params.get('track') || '';
  if (
    pathname.replace(/\/$/, '') !== '/aggregate-calculator' ||
    !Object.hasOwn(admissionTracks, id) ||
    admissionTracks[id].examOnly
  )
    return null;

  const merit = params.get('view') === 'merit';
  return (
    <div
      className="admission-switch"
      role="group"
      aria-label="University tools"
    >
      {['Aggregate Calculator', 'Merit List'].map((label, index) => (
        <button
          type="button"
          key={label}
          aria-pressed={merit === (index === 1)}
          onClick={() => {
            const next = new URLSearchParams(params);
            if (index) next.set('view', 'merit');
            else next.delete('view');
            setParams(next, { replace: true });
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
