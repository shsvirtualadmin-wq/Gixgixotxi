import { entryTestCriterionIndex, type AdmissionRoute } from '@/constants/admissionAggregates';
import records from '@/pages/meritHistory.json';
import { targetScore } from './studyReview';

type Group = {
  label: string;
  kind: string;
  url: string;
  rows: (string | number)[][];
};
const history: Record<string, Record<string, Group[]>> = records;
const fields: Record<string, RegExp> = {
  'computer-science':
    /comput|software|informatics|data science|artificial intelligence|cyber|information (systems|technology|security)|robotics|gaming|analytics|electronics/i,
  mathematics:
    /math|engineering|data science|comput|economics|statistics|finance|analytics|physics|robotics/i,
  physics:
    /physics|engineering|electronics|robotics|architecture|materials science/i,
  chemistry: /chem|pharm|materials|food|bioscience|mbbs|bds|biotech/i,
  biology: /bio|mbbs|bds|pharm|food|environment|agriculture|nutrition/i,
  english:
    /english|mass communication|media|law|llb|humanities|international relations|public administration/i,
  analytical:
    /analytics|economics|comput|data science|finance|business|bba|psychology|artificial intelligence/i,
  statistics:
    /statistic|data science|analytics|finance|economics|math|artificial intelligence/i,
};
export const subjectName = (s: string) =>
  s
    .split('-')
    .map((x) => x.charAt(0).toUpperCase() + x.slice(1))
    .join(' ');
export function interests(values: string[]) {
  return [
    ...new Set(
      values
        .filter((v) => typeof v === 'string')
        .map((v) => v.trim().toLowerCase().replace(/[ _]+/g, '-'))
        .filter((v) => Object.hasOwn(fields, v)),
    ),
  ];
}
function comparable(
  id: string,
  route: string,
  name: string,
  detail: string,
  round: string,
) {
  if (id === 'nust-net') return route.startsWith('NET');
  if (id === 'fast-nuces')
    return (
      /(?:Civil|Electrical|Computer) Engineering/i.test(name) ===
      (route === 'Engineering')
    );
  if (id === 'air-university') return false; // Only Kamra formulas and Islamabad cutoffs available.
  if (id === 'nums') return detail.endsWith('Open merit');
  if (id === 'comsats') return route.startsWith('Standard NTS');
  if (id === 'tcat') return !route.includes('no entry test');
  if (id === 'uet-ecat') {
    if (
      !detail.endsWith('· A1 open merit') ||
      !/^(4th list|Portal, 14 Sep)/.test(round)
    )
      return false;
    if (route.startsWith('Non-ECAT'))
      return /Business|English Language|^Chemistry$|^Physics$|^Mathematics$/.test(
        name,
      );
    return /Engineering|^Architecture$|Computer Science|Cybersecurity|Artificial Intelligence|Data Science|Applied Computing/.test(
      name,
    );
  }
  return true;
}
export function programsFor(
  id: string,
  route: AdmissionRoute,
  points: number[],
  saved: string[],
) {
  const subjects = interests(saved);
  const score = points.reduce((a, b) => a + b, 0);
  const percent = (i: number) => (100 * points[i]) / route.criteria[i][1];
  const results = [] as {
    name: string;
    detail: string;
    year: string;
    label: string;
    url: string;
    cutoff: number;
    gap: number;
    related: string[];
    block: string;
    minimum: number;
    goal: ReturnType<typeof targetScore>;
    current: number;
    met: boolean;
  }[];
  const seen = new Set<string>();
  for (const year of ['2026', '2025', '2024']) {
    for (const group of history[id]?.[year] || []) {
      if (group.kind === 'SailToNUST') continue;
      for (const row of group.rows) {
        const [name, detail, reported] = row as [string, string, number];
        if (!comparable(id, route.label, name, detail, group.label)) continue;
        // A mixed-route report does not identify which value belongs to a particular exam.
        // Use the upper end for a conservative planning target, never an admissions decision.
        const cutoff =
          id === 'fast-nuces'
            ? Math.max(
                ...group.rows
                  .filter((x) => x[0] === name && x[1] === detail)
                  .map((x) => Number(x[2])),
              )
            : reported;
        const key = [
          name,
          detail,
          group.label.replace(/^\d+(th|st|nd|rd) selection/, 'selection'),
        ].join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        let block = '',
          minimum = 0;
        if (
          id === 'nust-net' &&
          (percent(0) < 60 - 1e-8 ||
            (points.length === 3 && percent(1) < 60 - 1e-8))
        )
          block =
            'NUST requires 60% in both SSC and HSSC or equivalent. Check your final results.';
        if (id === 'fast-nuces') {
          const hssc = route.label === 'Engineering' ? 60 : 50;
          if (percent(0) < 60 - 1e-8 || percent(1) < hssc - 1e-8)
            block =
              'Check final marks. FAST requires 60% SSC and ' +
              hssc +
              '% HSSC or equivalent.';
        }
        if (id === 'nums') {
          if (percent(1) < 60 - 1e-8)
            block = 'NUMS requires 60% in FSc or equivalent.';
          minimum = name.includes('MBBS') ? 55 : 50;
        }
        if (id === 'comsats' && name === 'BS Computer Science') {
          if (
            percent(points.length - 2) < 50 - 1e-8 &&
            route.label.endsWith('DAE complete')
          )
            block =
              'Check the 50% intermediate or equivalent requirement for BS Computer Science.';
          minimum = 50;
        }
        const goal = targetScore(route, points, cutoff);
        const i = entryTestCriterionIndex(route);
        const current =
          i < 0 ? 0 : (percent(i) * route.criteria[i][2]!.max) / 100;
        if (goal) goal.needed = Math.max(goal.needed, minimum);
        const gap = cutoff - score;
        results.push({
          name,
          detail,
          year,
          label:
            id === 'fast-nuces'
              ? 'Highest reported across routes'
              : group.label,
          url: group.url,
          cutoff,
          gap,
          related: subjects.filter((s) => fields[s].test(name)),
          block,
          minimum,
          goal,
          current,
          met: !block && gap <= 1e-8 && current >= minimum - 1e-8,
        });
      }
    }
  }
  return results.sort(
    (a, b) =>
      b.related.length - a.related.length ||
      Number(!!a.block) - Number(!!b.block) ||
      Number(b.met) - Number(a.met) ||
      a.gap - b.gap,
  );
}
