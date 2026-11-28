export type PostSubjectTheme =
  | 'math'
  | 'physics'
  | 'chemistry'
  | 'biology'
  | 'computer'
  | 'english'
  | 'urdu'
  | 'islamiyat'
  | 'pak_studies'
  | 'unknown';

export interface SubjectDetectInput {
  subject?: string | null;
  category?: string | null;
  tags?: string[] | null;
  title?: string | null;
  description?: string | null;
  chapter?: string | null;
}

const SUBJECT_PATTERNS: Array<{ theme: Exclude<PostSubjectTheme, 'unknown'>; regex: RegExp }> = [
  {
    theme: 'physics',
    regex:
      /\b(physics|phy|kinematics|mechanics|thermodynamics|electromagnetism|electrostatics|magnetism|optics|quantum|waves?|pendulum|projectile|vector|force|newton|circuit|capacitor|kirchhoff|momentum|torque|work\s*energy|gravitation|oscillation|nuclear|ohms?\s*law)\b/i,
  },
  {
    theme: 'math',
    regex:
      /\b(math|maths|mathematics|calculus|algebra|geometry|trigonometry|trig|matrices|matrix|derivative|differentiation|integration|integral|quadratic|polynomial|logarithm|permutation|combination|probability|binomial|conic|parabola|vectors?|limit|series|statistics)\b/i,
  },
  {
    theme: 'chemistry',
    regex:
      /\b(chemistry|chem|organic|inorganic|stoichiometry|molarity|molality|titration|equilibrium|electrochemistry|periodic\s*table|hydrocarbon|alkane|alkene|alkyne|benzene|acid|base|redox|enthalpy|catalyst|isomer|bond|orbital|hybridization|mole)\b/i,
  },
  {
    theme: 'biology',
    regex:
      /\b(biology|bio|botany|zoology|genetics|anatomy|physiology|biochemistry|cell|mitosis|meiosis|dna|rna|enzyme|photosynthesis|respiration|nervous\s*system|kingdom|evolution|ecology|bacteria|virus|immunity|homeostasis|mdcat\s*bio)\b/i,
  },
  {
    theme: 'computer',
    regex:
      /\b(computer|cs|ics|coding|programming|python|javascript|typescript|c\+\+|java|html|css|sql|database|algorithm|binary|boolean|logic\s*gate|networking|array|loop|function|pointer|software|data\s*structure|oop)\b/i,
  },
  {
    theme: 'urdu',
    regex:
      /(\b(urdu|ghazal|nazm|tashreeh|mazmoon|khulasa|adab|iqbal|ghalib|mir\s*taqi)\b|[\u0600-\u06FF]{3,})/i,
  },
  {
    theme: 'islamiyat',
    regex:
      /\b(islamiyat|islamiat|islamic\s*studies|quran|hadith|hadees|seerah|seerat|fiqh|surah|ayat|sunnah|khulafa|tauheed|risalat)\b/i,
  },
  {
    theme: 'pak_studies',
    regex:
      /\b(pak\s*studies|pakistan\s*studies|mutalia|mutala|1947|quaid|lahore\s*resolution|constitution\s*of\s*pakistan|ideology\s*of\s*pakistan|two\s*nation|simla|partition)\b/i,
  },
  {
    theme: 'english',
    regex:
      /\b(english|grammar|essay|precis|comprehension|vocabulary|synonym|antonym|idiom|narration|active\s*passive|poetry|literature|novel|tenses|punctuation)\b/i,
  },
];

/**
 * Detects a post's academic subject theme from its explicit subject, category,
 * tags, chapter, title, and description. Falls back cleanly to 'unknown'.
 */
export function detectPostSubject(input: SubjectDetectInput): PostSubjectTheme {
  // 1. High-signal explicit metadata first (subject, category, tags)
  const primaryText = [
    input.subject || '',
    input.category || '',
    ...(Array.isArray(input.tags) ? input.tags : []),
  ]
    .join(' ')
    .trim();

  if (primaryText) {
    for (const entry of SUBJECT_PATTERNS) {
      if (entry.regex.test(primaryText)) {
        return entry.theme;
      }
    }
  }

  // 2. Fall back to chapter + title + description keywords
  const secondaryText = [input.chapter || '', input.title || '', (input.description || '').slice(0, 280)]
    .join(' ')
    .trim();

  if (secondaryText) {
    for (const entry of SUBJECT_PATTERNS) {
      if (entry.regex.test(secondaryText)) {
        return entry.theme;
      }
    }
  }

  return 'unknown';
}

export function normalizeFilterToSubjectTheme(filter?: string | null): PostSubjectTheme {
  if (!filter || filter === 'all') return 'unknown';
  return detectPostSubject({ subject: filter });
}

/**
 * Returns a concise, subject-tailored sample prompt for each of the 6 Boardly AI Mentors.
 */
export function getMentorSamplePrompt(mentorSlug: string, subject: PostSubjectTheme): string {
  const slug = (mentorSlug || '').toLowerCase();

  const bySubject: Record<PostSubjectTheme, Record<string, string>> = {
    physics: {
      noor: 'Solve a projectile motion numerical at 45° with initial velocity 20 m/s step by step.',
      zain: 'Give me 3 high-yield MDCAT/ECAT Physics MCQs on Electrostatics with trap options explained.',
      sehar: 'Make a 7-day FSc Physics revision sprint covering Mechanics, Waves, and Electricity.',
      hamza: 'Explain why electromagnetic induction happens using a simple everyday analogy.',
      mahnoor: 'How much weightage does Physics carry in NUST NET and ECAT merit aggregates?',
      aisha: 'Animate projectile motion at 45° and show horizontal and vertical velocity vectors step by step.',
    },
    math: {
      noor: 'Integrate ∫ x·e^x dx using integration by parts with every step clearly shown.',
      zain: 'Show me the fastest shortcut to solve trigonometric limit MCQs in NUST NET & FAST.',
      sehar: 'Create a 10-day FSc Mathematics past-paper practice plan for 1.5 hours per day.',
      hamza: 'Explain derivatives and integrals intuitively from first principles without memorizing rules.',
      mahnoor: 'What Math score do I need in NUST NET Engineering to get into CS or SE?',
      aisha: 'Visualize simple harmonic motion as a projection of circular motion on the whiteboard.',
    },
    chemistry: {
      noor: 'Balance a redox reaction in acidic medium step by step and show oxidation states.',
      zain: 'Quiz me on 3 tricky Organic Chemistry isomerism MCQs for MDCAT with shortcuts.',
      sehar: 'Build a 5-day Chemistry formula and named-reactions revision timetable before boards.',
      hamza: 'Explain Le Chatelier’s Principle intuitively so I never mix up equilibrium shifts.',
      mahnoor: 'Compare MDCAT Chemistry weightage vs UET ECAT Chemistry and how to prioritize chapters.',
      aisha: 'Animate gas molecule collisions and pressure-volume relationship (Boyle’s Law) step by step.',
    },
    biology: {
      noor: 'Walk through the stages of aerobic cellular respiration and total ATP yield step by step.',
      zain: 'Give me 3 MDCAT Biology MCQs on Enzymes and Genetics and point out common traps.',
      sehar: 'Plan a 14-day MDCAT Biology high-yield chapter revision routine with daily MCQ drills.',
      hamza: 'Explain DNA replication and leading vs lagging strands in super simple terms.',
      mahnoor: 'Calculate my MDCAT aggregate and tell me safe scores for top public medical colleges.',
      aisha: 'Animate fluid pressure and blood flow velocity using Bernoulli’s principle on the whiteboard.',
    },
    computer: {
      noor: 'Trace binary search vs linear search step by step and compare their time complexity.',
      zain: 'Give me 3 FAST/NET Computer Science MCQs on logic gates and binary conversions.',
      sehar: 'Make a 1-week ICS Computer Science study schedule covering SQL, C, and Logic Gates.',
      hamza: 'Explain pointers, memory addresses, and recursion using a simple real-world analogy.',
      mahnoor: 'Compare NUST, FAST, and GIKI Computer Science admission tests and closing merits.',
      aisha: 'Animate how electric current flows through a series vs parallel circuit step by step.',
    },
    english: {
      noor: 'Break down active-to-passive voice rules and direct-indirect speech with solved examples.',
      zain: 'Give me 3 MDCAT/NET English vocabulary and sentence-correction MCQs with elimination tips.',
      sehar: 'Build a 15-minute daily English grammar and précis routine for board exams.',
      hamza: 'Explain conditional sentences (Zero, 1st, 2nd, 3rd) clearly with memorable examples.',
      mahnoor: 'How important is the English section in LUMS LCAT, NUST NET, and MDCAT?',
      aisha: 'Animate a transverse wave showing wavelength, amplitude, and frequency step by step.',
    },
    urdu: {
      noor: 'Guide me on writing a high-scoring Urdu ghazal tashreeh with proper structure and references.',
      zain: 'Quiz me on FSc Urdu grammar (mutradif, mutazad, tashbeeh, isteara) MCQs.',
      sehar: 'Plan a 3-day Urdu board exam prep routine for essays, khulasa, and tashreeh.',
      hamza: 'Explain the difference between Tashbeeh, Isteara, and Talmeeh with easy examples.',
      mahnoor: 'How do Matric and FSc Urdu marks affect my overall university admission aggregate?',
      aisha: 'Animate Newton’s second law on an inclined plane with force arrows step by step.',
    },
    islamiyat: {
      noor: 'Outline a structured board-exam long answer on the importance of Tauheed with references.',
      zain: 'Test me with 5 quick board-style Islamiyat MCQs on Seerah and Khulafa-e-Rashideen.',
      sehar: 'Make a 4-day Islamiyat revision schedule balancing verses, Ahadith, and short questions.',
      hamza: 'Summarize the core themes of Surah Al-Anfal in clear, easy-to-remember points.',
      mahnoor: 'How are FSc Part 1 compulsory subjects counted in Pakistani university merit formulas?',
      aisha: 'Animate planetary orbits and gravitational centripetal force step by step.',
    },
    pak_studies: {
      noor: 'Create a crisp timeline of key milestones from the 1940 Lahore Resolution to 1947.',
      zain: 'Give me 5 high-frequency Pakistan Studies board MCQs on the 1973 Constitution.',
      sehar: 'Build a 3-day Pakistan Studies cramming plan with dates and headings.',
      hamza: 'Explain the salient features of the 1973 Constitution in plain, memorable terms.',
      mahnoor: 'What documents and equivalences are needed for NUST, FAST, and MDCAT admissions?',
      aisha: 'Animate how refraction bends light through a glass prism step by step.',
    },
    unknown: {
      noor: 'Solve a tricky FSc/Matric past-paper question step by step and show the key formula.',
      zain: 'Give me 3 high-yield entry-test MCQs and show how to eliminate wrong options fast.',
      sehar: 'Build a realistic 2-hour daily study timetable for my upcoming board exams.',
      hamza: 'Explain a tough science or math concept from first principles with a real-life analogy.',
      mahnoor: 'Help me compare NUST NET, FAST, GIKI, and MDCAT test dates and aggregate formulas.',
      aisha: 'Animate projectile motion at 45° step by step on the interactive physics whiteboard.',
    },
  };

  return bySubject[subject]?.[slug] || bySubject.unknown[slug] || bySubject.unknown.noor;
}
