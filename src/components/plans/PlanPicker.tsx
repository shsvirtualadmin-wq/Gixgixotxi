import { BOARDLY_PLANS, type PlanTier } from '@/lib/planTier';
import type { buildPlansCatalog } from '@/config/plans';
import '@/pages/PricingPage.css';

type Props = {
  selected: PlanTier;
  setSelected: (tier: PlanTier) => void;
  catalog: ReturnType<typeof buildPlansCatalog>;
  billingCycle: 'monthly' | 'annual';
};

export function PlanPicker({ selected, setSelected, catalog, billingCycle }: Props) {
  return (
    <div role="group" aria-label="View plan details" className="pricing-picker">
      {(['free', 'pro', 'plus', 'max'] as const).map(tier => {
        const price = tier === 'free' ? 0 : catalog[`${tier}_${billingCycle}`].price_pkr;
        return (
          <button key={tier} type="button" aria-pressed={tier === selected}
            onClick={() => setSelected(tier)}>
            {BOARDLY_PLANS[tier].shortName}
            <span>{price.toLocaleString('en-PK')}</span>
          </button>
        );
      })}
    </div>
  );
}
