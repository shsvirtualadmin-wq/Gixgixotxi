export type Criterion = [label: string, weight: number];
export interface AdmissionRoute {
  label: string;
  criteria: Criterion[];
}
interface AdmissionTrack {
  name: string;
  source: string;
  routes?: AdmissionRoute[];
  note?: string;
}

const ssc = 'Matric / SSC or equivalent';
const hssc = 'HSSC or equivalent';
const first = 'HSSC Part I';
const oLevel = 'O Level IBCC equivalence';
const percentile = 'PIEAS test percentile';
const route = (label: string, ...criteria: Criterion[]): AdmissionRoute => ({ label, criteria });

export const admissionTracks: Record<string, AdmissionTrack> = {
  'fast-nuces': {
    name: 'FAST-NUCES', source: 'https://www.nu.edu.pk/admissions/eligibilitycriteria',
    note: 'Use your final test percentage after section weighting and negative marking. Use Part I if Part II results are pending.',
    routes: [
      route('Computing or business', [ssc, 10], [hssc, 40], ['Admission test', 50]),
      route('Engineering', [ssc, 17], [hssc, 50], ['Admission test', 33]),
    ],
  },
  'nust-net': {
    name: 'NUST (NET)', source: 'https://nust.edu.pk/admissions/undergraduates/merit-criteria-for-admission-on-net-basis/',
    routes: [
      route('NET · general undergraduate', [ssc, 10], ['HSSC Part I / HSSC or equivalent', 15], ['Best applicable NET score', 75]),
      route('NET · final-year A Level', [oLevel, 25], ['Best applicable NET score', 75]),
    ],
  },
  giki: {
    name: 'GIKI', source: 'https://giki.edu.pk/admissions/admissions-undergraduates/ugradhow-to-apply/',
    routes: [route('Undergraduate admission test', [ssc, 15], ['GIKI admission test', 85])],
    note: 'For IB, high school diploma, BSc or DAE, use your last completed qualification for the academic component.',
  },
  comsats: {
    name: 'COMSATS', source: 'https://ww2.comsats.edu.pk/ro/Prospectus/UG_Prospectus/Undergraduate-Prospectus-2025-26.pdf#page=46',
    routes: [route('Standard undergraduate NTS route', [ssc, 10], [hssc, 40], ['NTS NAT', 50])],
    note: 'For programs using the standard NAT formula. Programs with a creative aptitude test have separate criteria.',
  },
  'uet-ecat': {
    name: 'UET Lahore (ECAT)', source: 'https://admission.uet.edu.pk/uploads/prospectus/SPR-2027-1_c7d0c424-8fa2-4254-9fc3-47cd804e8aa0.pdf#page=19',
    routes: [
      route('ECAT · intermediate', [ssc, 17], [first, 50], ['ECAT', 33]),
      route('ECAT · O/A Level', [oLevel, 67], ['ECAT', 33]),
      route('ECAT · DAE', ['DAE years 1 and 2 combined', 67], ['ECAT', 33]),
      route('Non-ECAT · intermediate', [ssc, 25], [first, 75]),
    ],
  },
  tcat: {
    name: 'UET Taxila (TCAT)', source: 'https://admissions.uettaxila.edu.pk/FAQS.php',
    routes: [route('Entry-test route', [ssc, 17], ['HSSC I / DAE years 1 and 2', 50], ['TCAT / ECAT or equivalent', 33])],
  },
  pieas: {
    name: 'PIEAS', source: 'https://admissions.pieas.edu.pk/Admissions/Contents/Information%20leaflet%20BS-Programs-Updated_02012026.pdf#page=2',
    routes: [route('BS · SSC and HSSC', [ssc, 15], [first, 25], [percentile, 60]), route('BS · O/A Level', [oLevel, 40], [percentile, 60])],
    note: 'Use the percentile reported by PIEAS for the written test.',
  },
  'air-university': {
    name: 'Air University', source: 'https://aack.au.edu.pk/Pages/Admission/prepare_adm_test.aspx',
    routes: [route('Engineering · Kamra criteria', [ssc, 10], [hssc, 50], ['Entrance test', 40]), route('Non-engineering · Kamra criteria', [ssc, 15], [hssc, 35], ['Entrance test', 50])],
  },
  'bahria-university': {
    name: 'Bahria University', source: 'https://www.bahria.edu.pk/content/Downloads/424a2350-5ce2-4933-843e-7753af99b17e.pdf',
    routes: [route('General undergraduate · BUET', [ssc, 10], [hssc, 30], ['BU admission test / ETS', 60])],
  },
  'ned-university': {
    name: 'NED University', source: 'https://www.neduet.edu.pk/sites/default/files/Admissions-2026/FAQ.pdf#page=3',
    routes: [route('Undergraduate · final result pending', ['HSC Part I / O Level or equivalent', 40], ['NED entry test', 60])],
  },
  mdcat: {
    name: 'PM&DC MDCAT', source: 'https://pmdc.pk/Documents/Others/Admissions%20Regulations-2025.pdf#page=8',
    routes: [route('MBBS / BDS · standard merit', [ssc, 10], ['FSc pre-medical or equivalent', 40], ['MDCAT', 50])],
  },
  nums: {
    name: 'NUMS', source: 'https://numspak.edu.pk/news-detail/centralized-admissions-mbbs-bds-session-2026-27',
    routes: [route('MBBS / BDS · open merit', [ssc, 10], ['FSc pre-medical or equivalent', 40], ['NUMS MDCAT', 50])],
  },
  'iba-karachi': {
    name: 'IBA Karachi', source: 'https://admissions.iba.edu.pk/',
    note: 'IBA publishes program and round-specific cutoffs for direct admission and interview shortlisting. Check your section scores against the result sheet for your round.',
  },
  'lums-lcat': {
    name: 'LUMS (LCAT)', source: 'https://admission.lums.edu.pk/admission-policy',
    note: 'LUMS reviews your application, academic record and test results together. Boardly has no published fixed weights to calculate a final admission aggregate.',
  },
  aku: {
    name: 'Aga Khan University', source: 'https://www.aku.edu/admissions/Documents/admission-information-MBBS.pdf',
    note: 'The MBBS selection process includes shortlisting and interviews. Your school and test marks alone cannot determine your final selection score.',
  },
};

export function weightedPoints(score: string, total: string, weight: number): number | null {
  if (!score.trim() || !total.trim()) return null;
  const earned = Number(score);
  const maximum = Number(total);
  if (!Number.isFinite(earned) || !Number.isFinite(maximum) || maximum <= 0 || earned < 0 || earned > maximum) return null;
  return earned / maximum * weight;
}
