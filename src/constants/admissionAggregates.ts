export type Criterion = [label: string, weight: number];
export interface AdmissionRoute {
  label: string;
  criteria: Criterion[];
}
interface AdmissionTrack {
  name: string;
  source: string;
  routes?: AdmissionRoute[];
  examOnly?: boolean;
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
    name: 'NUST (NET / ACT / SAT)', source: 'https://nust.edu.pk/admissions/undergraduates/merit-criteria-for-admission-on-net-basis/',
    routes: [
      route('NET · general undergraduate', [ssc, 10], ['HSSC Part I / HSSC or equivalent', 15], ['Best applicable NET score', 75]),
      route('NET · final-year A Level', [oLevel, 25], ['Best applicable NET score', 75]),
      route('ACT / SAT · national seat', [ssc, 10], [hssc, 15], ['Applicable ACT / SAT score', 75]),
      route('ACT / SAT · national seat, final-year A Level', [oLevel, 25], ['Applicable ACT / SAT score', 75]),
      route('ACT / SAT · international seat', ['Applicable ACT / SAT score', 100]),
    ],
  },
  giki: {
    name: 'GIKI', source: 'https://giki.edu.pk/admissions/admissions-undergraduates/ugradhow-to-apply/',
    routes: [route('Undergraduate admission test', [ssc, 15], ['GIKI admission test', 85])],
    note: 'For IB, high school diploma, BSc or DAE, use your last completed qualification for the academic component.',
  },
  comsats: {
    name: 'COMSATS', source: 'https://ww2.comsats.edu.pk/QEC/downloads/Notification%202323%20CUI%20UG%20Admission%20Merit%20Criteria.pdf',
    routes: [
      route('Standard NTS route · HSSC, A Level or DAE complete', [ssc, 10], ['Completed HSSC / A Level / DAE', 40], ['NTS NAT', 50]),
      route('Standard NTS route · HSSC Part II pending', [ssc, 10], [first, 40], ['NTS NAT', 50]),
      route('Standard NTS route · A Level results pending', [oLevel, 50], ['NTS NAT', 50]),
      route('Architecture, Design or Fine Arts · creative aptitude', ['Past Academic Score (PAS)', 15], ['NTS NAT', 15], ['Drawing', 25], ['Write-up', 10], ['Interview', 30], ['Portfolio', 5]),
    ],
    note: 'For these routes, use IBCC equivalence where applicable. For the creative aptitude route, calculate PAS using the qualification table in the official notice first.',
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
    name: 'UET Taxila (TCAT)', source: 'https://admissions.uettaxila.edu.pk/Admission_Eligibility.php',
    routes: [
      route('Engineering, Computing or Technology · entry-test route', [ssc, 17], ['HSSC Part I / DAE years 1 and 2 / equivalent', 50], ['TCAT / ECAT or equivalent', 33]),
      route('Mathematics or Physics · no entry test', [ssc, 30], [first, 70]),
    ],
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
    name: 'PM&DC MDCAT', source: 'https://pmdc.pk/Documents/law/PM%26DC%20%28ADMISSIONS%2C%20CURRICULUM%20AND%20CONDUCT%29%20POLICY%20AND%20REGULATIONS%202026.pdf#page=4',
    routes: [route('MBBS / BDS · standard merit', [ssc, 10], ['FSc pre-medical or equivalent', 40], ['MDCAT', 50])],
  },
  nums: {
    name: 'NUMS', source: 'https://numspak.edu.pk/news-detail/centralized-admissions-mbbs-bds-session-2026-27',
    routes: [route('MBBS / BDS · open merit', [ssc, 10], ['FSc pre-medical or equivalent', 40], ['NUMS MDCAT', 50])],
  },
  'iba-karachi': {
    name: 'IBA Karachi', source: 'https://admissions.iba.edu.pk/AdmissionPolicy.php',
    note: 'IBA publishes program and round-specific cutoffs for direct admission and interview shortlisting. Check your section scores against the result sheet for your round.',
  },
  'lums-lcat': {
    name: 'LUMS (LCAT)', source: 'https://admission.lums.edu.pk/admission-policy',
    note: 'LUMS reviews your application, academic record and test results together. Boardly has no published fixed weights to calculate a final admission aggregate.',
  },
  aku: {
    name: 'Aga Khan University', source: 'https://www.aku.edu/admissions/mbbs/Pages/home.aspx',
    note: 'The MBBS selection process includes shortlisting and interviews. Your school and test marks alone cannot determine your final selection score.',
  },
  etea: {
    name: 'ETEA', source: 'https://etea.edu.pk/', examOnly: true,
    note: 'ETEA runs entrance tests for multiple institutions. Use the formula published by the university and program you are applying to.',
  },
  'nts-nat': {
    name: 'NTS NAT', source: 'https://nts.org.pk/Products/NTSNAT/nat-paper-pattern.php', examOnly: true,
    note: 'NAT is an entrance-test score, not an admission aggregate. Choose COMSATS above if that is where you are applying.',
  },
  'usat-hec': {
    name: 'HEC USAT', source: 'https://www.hec.gov.pk/english/news/news/Pages/USAT-HEC.aspx', examOnly: true,
    note: 'Universities decide whether to accept USAT and how to use it in their selection process.',
  },
  sat: {
    name: 'Digital SAT', source: 'https://satsuite.collegeboard.org/sat/scores/understanding-scores', examOnly: true,
    note: 'Use your official scaled SAT score and the admissions policy of the program you are applying to. A practice raw score is not a scaled SAT score.',
  },
  ielts: {
    name: 'IELTS', source: 'https://ielts.org/take-a-test/your-results/ielts-scoring-in-detail', examOnly: true,
    note: 'IELTS reports bands. Institutions set their own band requirements; an IELTS band is not a university merit percentage.',
  },
  acca: {
    name: 'ACCA', source: 'https://www.accaglobal.com/pk/en/student/getting-started/acca-qualification-structure.html', examOnly: true,
    note: 'This is a professional qualification with individual exam results, not a university admission aggregate.',
  },
  ca: {
    name: 'CA Pakistan (ICAP)', source: 'https://icap.org.pk/students/study-resources/education-scheme-2025/study-resources/', examOnly: true,
    note: 'ICAP sets entry and progression requirements for this professional qualification. There is no Boardly university aggregate to calculate here.',
  },
};

export function weightedPoints(score: string, total: string, weight: number): number | null {
  if (!score.trim() || !total.trim()) return null;
  const earned = Number(score);
  const maximum = Number(total);
  if (!Number.isFinite(earned) || !Number.isFinite(maximum) || maximum <= 0 || earned < 0 || earned > maximum) return null;
  return earned / maximum * weight;
}
