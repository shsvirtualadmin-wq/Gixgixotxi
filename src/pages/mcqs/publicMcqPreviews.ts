export interface SampleMcqItem {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
}

function getSubjectSampleQuestions(subjectSlug: string): SampleMcqItem[] {
  const s = subjectSlug.toLowerCase();

  if (s.includes('math')) {
    return [
      {
        id: 'sample-math-1',
        question: `If $f(x) = x^2 - 4x + 7$, what is the minimum value of $f(x)$ for $x \\in \\mathbb{R}$?`,
        options: ['$3$', '$4$', '$7$', '$-3$'],
        correctIndex: 0,
        explanation:
          'Complete the square: $$f(x) = (x - 2)^2 + 3$$ Since $(x - 2)^2 \\ge 0$ for all real $x$, the minimum value is $3$ at $x = 2$.',
        difficulty: 'Easy',
      },
      {
        id: 'sample-math-2',
        question: 'Evaluate the derivative of $y = \\sin(2x) + e^{3x}$ with respect to $x$:',
        options: [
          '$2\\cos(2x) + 3e^{3x}$',
          '$\\cos(2x) + e^{3x}$',
          '$-2\\cos(2x) + 3e^{3x}$',
          '$2\\sin(2x) + 3e^{3x}$',
        ],
        correctIndex: 0,
        explanation:
          'Using the chain rule: $$\\frac{d}{dx}[\\sin(2x)] = 2\\cos(2x)$$ and $$\\frac{d}{dx}[e^{3x}] = 3e^{3x}$$ Combining both gives $2\\cos(2x) + 3e^{3x}$.',
        difficulty: 'Medium',
      },
      {
        id: 'sample-math-3',
        question: 'If the vectors $\\vec{u} = 2\\hat{i} - 3\\hat{j} + \\hat{k}$ and $\\vec{v} = \\hat{i} + 2\\hat{j} + c\\hat{k}$ are orthogonal, then $c$ equals:',
        options: ['$4$', '$-4$', '$2$', '$0$'],
        correctIndex: 0,
        explanation:
          'Two vectors are orthogonal when their dot product is zero: $$\\vec{u} \\cdot \\vec{v} = (2)(1) + (-3)(2) + (1)(c) = 0 \\implies 2 - 6 + c = 0 \\implies c = 4$$',
        difficulty: 'Medium',
      },
      {
        id: 'sample-math-4',
        question: 'What is the value of $\\lim_{x \\to 0} \\frac{\\sin(5x)}{x}$?',
        options: ['$5$', '$1$', '$0$', '$\\frac{1}{5}$'],
        correctIndex: 0,
        explanation:
          'Rewrite the limit using the standard identity $\\lim_{u \\to 0} \\frac{\\sin u}{u} = 1$: $$\\lim_{x \\to 0} 5 \\cdot \\frac{\\sin(5x)}{5x} = 5 \\times 1 = 5$$',
        difficulty: 'Easy',
      },
    ];
  }

  if (s.includes('phys')) {
    return [
      {
        id: 'sample-phys-1',
        question: `A projectile that lands at its launch height is launched at an angle $\\theta = 45^\\circ$ with initial speed $v_0 = 20\\text{ m/s}$ ($g = 10\\text{ m/s}^2$). Ignoring air resistance, what is its horizontal range $R$?`,
        options: ['$40\\text{ m}$', '$20\\text{ m}$', '$80\\text{ m}$', '$10\\text{ m}$'],
        correctIndex: 0,
        explanation:
          'The horizontal range is given by: $$R = \\frac{v_0^2 \\sin(2\\theta)}{g} = \\frac{(20)^2 \\sin(90^\\circ)}{10} = \\frac{400 \\times 1}{10} = 40\\text{ m}$$',
        difficulty: 'Easy',
      },
      {
        id: 'sample-phys-2',
        question: 'If the kinetic energy $K$ of a particle of mass $m$ is doubled, by what factor does its linear momentum $p$ increase?',
        options: ['$\\sqrt{2}$', '$2$', '$4$', '$\\frac{1}{\\sqrt{2}}$'],
        correctIndex: 0,
        explanation:
          'Since $K = \\frac{p^2}{2m}$, momentum is related to kinetic energy by: $$p = \\sqrt{2mK}$$ Doubling $K$ multiplies $p$ by $\\sqrt{2}$.',
        difficulty: 'Medium',
      },
      {
        id: 'sample-phys-3',
        question: 'Two resistors of $6\\,\\Omega$ and $3\\,\\Omega$ are connected in parallel across a $12\\text{ V}$ ideal battery. What is the total current drawn from the battery?',
        options: ['$6\\text{ A}$', '$2\\text{ A}$', '$4\\text{ A}$', '$9\\text{ A}$'],
        correctIndex: 0,
        explanation:
          'First find the equivalent resistance: $$R_{\\text{eq}} = \\frac{6 \\times 3}{6 + 3} = 2\\,\\Omega$$ By Ohm’s Law, $$I = \\frac{V}{R_{\\text{eq}}} = \\frac{12\\text{ V}}{2\\,\\Omega} = 6\\text{ A}$$',
        difficulty: 'Medium',
      },
      {
        id: 'sample-phys-4',
        question: 'What is the de Broglie wavelength $\\lambda$ of a particle with momentum $p$?',
        options: ['$\\lambda = \\frac{h}{p}$', '$\\lambda = hp$', '$\\lambda = \\frac{p}{h}$', '$\\lambda = \\frac{hc}{p}$'],
        correctIndex: 0,
        explanation:
          'By de Broglie’s hypothesis, matter waves have wavelength inversely proportional to linear momentum: $$\\lambda = \\frac{h}{p} = \\frac{h}{mv}$$',
        difficulty: 'Easy',
      },
    ];
  }

  if (s.includes('chem')) {
    return [
      {
        id: 'sample-chem-1',
        question: 'How many moles of oxygen gas ($\\text{O}_2$) are required for the complete combustion of $2\\text{ moles}$ of methane ($\\text{CH}_4$)?',
        options: ['$4\\text{ moles}$', '$2\\text{ moles}$', '$1\\text{ mole}$', '$6\\text{ moles}$'],
        correctIndex: 0,
        explanation:
          'From the balanced equation: $$\\text{CH}_4 + 2\\text{O}_2 \\rightarrow \\text{CO}_2 + 2\\text{H}_2\\text{O}$$ $1\\text{ mole}$ of $\\text{CH}_4$ requires $2\\text{ moles}$ of $\\text{O}_2$, so $2\\text{ moles}$ require $4\\text{ moles}$ of $\\text{O}_2$.',
        difficulty: 'Easy',
      },
      {
        id: 'sample-chem-2',
        question: 'What is the $\\text{pH}$ of a $0.001\\text{ M}$ aqueous solution of $\\text{HCl}$ at $25^\\circ\\text{C}$?',
        options: ['$3$', '$2$', '$1$', '$11$'],
        correctIndex: 0,
        explanation:
          '$\\text{HCl}$ is a strong monoprotic acid, so $[\\text{H}^+] = 10^{-3}\\text{ M}$: $$\\text{pH} = -\\log_{10}[\\text{H}^+] = -\\log_{10}(10^{-3}) = 3$$',
        difficulty: 'Easy',
      },
      {
        id: 'sample-chem-3',
        question: 'Which orbital hybridization is exhibited by the carbon atoms in ethyne ($\\text{HC}\\equiv\\text{CH}$)?',
        options: ['$sp$', '$sp^2$', '$sp^3$', '$dsp^2$'],
        correctIndex: 0,
        explanation:
          'Each carbon in ethyne forms two $\\sigma$-bonds ($180^\\circ$ linear geometry) and two $\\pi$-bonds, corresponding to $sp$ hybridization.',
        difficulty: 'Medium',
      },
      {
        id: 'sample-chem-4',
        question: 'For an exothermic reaction at equilibrium, increasing the temperature will shift the equilibrium position:',
        options: [
          'In the backward (reactant) direction',
          'In the forward (product) direction',
          'No change in equilibrium position',
          'Doubles the equilibrium constant $K_c$',
        ],
        correctIndex: 0,
        explanation:
          'By Le Chatelier’s principle, adding heat to an exothermic reaction ($\\Delta H < 0$) favors the endothermic reverse direction, decreasing $K_c$.',
        difficulty: 'Medium',
      },
    ];
  }

  if (s.includes('bio')) {
    return [
      {
        id: 'sample-bio-1',
        question: 'Which cellular organelle is responsible for aerobic respiration and ATP synthesis via oxidative phosphorylation?',
        options: ['Mitochondrion', 'Golgi apparatus', 'Ribosome', 'Lysosome'],
        correctIndex: 0,
        explanation:
          'The inner mitochondrial membrane cristae house the electron transport chain and ATP synthase complexes that drive oxidative phosphorylation.',
        difficulty: 'Easy',
      },
      {
        id: 'sample-bio-2',
        question: 'In enzyme kinetics, a competitive inhibitor affects the reaction rate by:',
        options: [
          'Increasing the apparent $K_m$ without changing $V_{\\max}$',
          'Decreasing $V_{\\max}$ without changing $K_m$',
          'Decreasing both $K_m$ and $V_{\\max}$',
          'Irreversibly denaturing the active site',
        ],
        correctIndex: 0,
        explanation:
          'A competitive inhibitor competes with the substrate for the active site. High substrate concentration can overcome it ($V_{\\max}$ unchanged), while apparent $K_m$ increases.',
        difficulty: 'Medium',
      },
      {
        id: 'sample-bio-3',
        question: 'During the light-dependent reactions of photosynthesis, photolysis of water ($\\text{H}_2\\text{O}$) is directly associated with:',
        options: ['Photosystem II (P680)', 'Photosystem I (P700)', 'Calvin Cycle', 'Cytochrome $b_6f$'],
        correctIndex: 0,
        explanation:
          'The oxygen-evolving complex of Photosystem II splits water: $$2\\text{H}_2\\text{O} \\rightarrow 4\\text{H}^+ + 4e^- + \\text{O}_2$$ replacing electrons excited from P680.',
        difficulty: 'Medium',
      },
      {
        id: 'sample-bio-4',
        question: 'How many net ATP molecules are produced per glucose molecule during cytoplasmic glycolysis?',
        options: ['$2\\text{ ATP}$', '$4\\text{ ATP}$', '$36\\text{ ATP}$', '$38\\text{ ATP}$'],
        correctIndex: 0,
        explanation:
          'Glycolysis invests $2\\text{ ATP}$ in the preparatory phase and generates $4\\text{ ATP}$ in the payoff phase, yielding a net gain of $2\\text{ ATP}$ per glucose.',
        difficulty: 'Easy',
      },
    ];
  }

  if (s.includes('comp')) {
    return [
      {
        id: 'sample-cs-1',
        question: 'What is the worst-case time complexity of binary search on a sorted array of $n$ elements?',
        options: ['$\\mathcal{O}(\\log n)$', '$\\mathcal{O}(n)$', '$\\mathcal{O}(n \\log n)$', '$\\mathcal{O}(1)$'],
        correctIndex: 0,
        explanation:
          'Binary search halves the search interval on each comparison, requiring at most $\\lfloor \\log_2 n \\rfloor + 1 = \\mathcal{O}(\\log n)$ steps.',
        difficulty: 'Easy',
      },
      {
        id: 'sample-cs-2',
        question: 'In relational database design, a foreign key is used to enforce:',
        options: [
          'Referential integrity between two tables',
          'Entity uniqueness within the same table',
          'First Normal Form (1NF) atomicity',
          'Full-text indexing on character columns',
        ],
        correctIndex: 0,
        explanation:
          'A foreign key references a primary/unique key in a parent table, guaranteeing referential integrity across related relations.',
        difficulty: 'Easy',
      },
      {
        id: 'sample-cs-3',
        question: 'Which layer of the OSI model is responsible for logical addressing and routing IP packets between networks?',
        options: ['Network Layer (Layer 3)', 'Data Link Layer (Layer 2)', 'Transport Layer (Layer 4)', 'Session Layer (Layer 5)'],
        correctIndex: 0,
        explanation:
          'The Network Layer (Layer 3) handles logical IP addressing and routing packets across interconnected networks.',
        difficulty: 'Medium',
      },
      {
        id: 'sample-cs-4',
        question: 'Which data structure operates on a Last-In, First-Out (LIFO) principle and is used to manage function call frames?',
        options: ['Stack', 'Queue', 'Min-Heap', 'Adjacency List'],
        correctIndex: 0,
        explanation:
          'A stack pushes and pops elements from the top in LIFO order, making it ideal for managing activation records on the call stack.',
        difficulty: 'Easy',
      },
    ];
  }

  return [
    {
      id: 'sample-eng-1',
      question: 'Choose the grammatically correct sentence:',
      options: [
        'Neither the captain nor the players were aware of the schedule change.',
        'Neither the captain nor the players was aware of the schedule change.',
        'Neither the captain or the players were aware of the schedule change.',
        'Neither the captain nor the players has been aware of the schedule change.',
      ],
      correctIndex: 0,
      explanation:
        'With correlative conjunctions "neither ... nor", the verb agrees in number with the closer subject ("players" is plural, so "were" is correct).',
      difficulty: 'Medium',
    },
    {
      id: 'sample-eng-2',
      question: 'Select the closest synonym for the word "EPHEMERAL":',
      options: ['Short-lived', 'Permanent', 'Resilient', 'Ambiguous'],
      correctIndex: 0,
      explanation:
        '"Ephemeral" means lasting for a very short time (transient, fleeting).',
      difficulty: 'Easy',
    },
    {
      id: 'sample-eng-3',
      question: 'Identify the correct passive voice transformation of: "The committee will announce the merit list tomorrow."',
      options: [
        'The merit list will be announced by the committee tomorrow.',
        'The merit list would be announced by the committee tomorrow.',
        'The merit list is announced by the committee tomorrow.',
        'The merit list will have been announced by the committee tomorrow.',
      ],
      correctIndex: 0,
      explanation:
        'Future simple active ("will + base verb") converts to future simple passive ("will be + past participle").',
      difficulty: 'Easy',
    },
    {
      id: 'sample-eng-4',
      question: 'Select the correct preposition to complete the sentence: "The candidate was exempted ___ paying the late registration fee."',
      options: ['from', 'of', 'with', 'against'],
      correctIndex: 0,
      explanation:
        'The verb "exempt" takes the fixed preposition "from" ("exempted from doing something").',
      difficulty: 'Easy',
    },
  ];
}

// Intentional, reviewed associations by stable syllabus ID rather than fuzzy titles.
const CURATED_SUBJECT_QUESTION_IDS: Partial<Record<string, string[]>> = {
  'math11-04': ['sample-math-1'],
  'math12-01': ['sample-math-4'],
  'math12-02': ['sample-math-2'],
  'math12-07': ['sample-math-3'],
  'phy11-03': ['sample-phys-1'],
  'phy11-04': ['sample-phys-2'],
  'phy12-02': ['sample-phys-3'],
  'phy12-08': ['sample-phys-4'],
  'chem11-01': ['sample-chem-1'],
  'chem11-06': ['sample-chem-3'],
  'chem11-08': ['sample-chem-4'],
  'bio11-03': ['sample-bio-2'],
  'bio11-04': ['sample-bio-1'],
  'bio11-10': ['sample-bio-3', 'sample-bio-4'],
  'cs11-02': ['sample-cs-3'],
  'cs12-02': ['sample-cs-2'],
  'eng11-01': ['sample-eng-1'],
  'eng11-03': ['sample-eng-4'],
  'eng11-04': ['sample-eng-2'],
  'eng12-04': ['sample-eng-3'],
};

const CHAPTER_PREVIEWS: Partial<Record<string, SampleMcqItem[]>> = {
  'phy11-01': [
    {
      id: 'measurement-si-unit',
      question: 'Which of these is an SI base unit?',
      options: ['Newton', 'Joule', 'Kelvin', 'Pascal'],
      correctIndex: 2,
      explanation: 'Kelvin is the SI base unit of thermodynamic temperature. The other three units are derived.',
      difficulty: 'Easy',
    },
    {
      id: 'measurement-significant-figures',
      question: 'How many significant figures are in the measurement 0.00450 m?',
      options: ['2', '3', '4', '5'],
      correctIndex: 1,
      explanation: 'The leading zeros locate the decimal point. The 4, 5, and trailing zero are significant.',
      difficulty: 'Easy',
    },
  ],
  'math11-01': [
    {
      id: 'number-systems-irrational',
      question: 'Which of the following numbers is irrational?',
      options: ['$0.125$', '$-7$', '$3/11$', '$\\sqrt{5}$'],
      correctIndex: 3,
      explanation: 'The square root of a positive integer that is not a perfect square is irrational. Each of the other choices is a ratio of integers.',
      difficulty: 'Easy',
    },
    {
      id: 'number-systems-closure',
      question: 'Which operation is not closed on the set of integers?',
      options: ['Addition', 'Multiplication', 'Division by a nonzero integer', 'Subtraction'],
      correctIndex: 2,
      explanation: 'Dividing one integer by a nonzero integer can produce a non-integer, such as 1/2.',
      difficulty: 'Easy',
    },
  ],
};

// The public question-bank endpoint intentionally omits answer keys. Curated questions
// provide self-contained previews without exposing keyed bank data or guessing the chapter.
export function getPublicMcqPreview(subjectSlug: string, chapterId: string) {
  const subjectQuestions = getSubjectSampleQuestions(subjectSlug);
  const taggedChapterQuestions = subjectQuestions.filter((item) =>
    CURATED_SUBJECT_QUESTION_IDS[chapterId]?.includes(item.id)
  );
  const chapterQuestions = CHAPTER_PREVIEWS[chapterId] ??
    (taggedChapterQuestions.length > 0 ? taggedChapterQuestions : undefined);
  return { chapterQuestions, sampleQuestions: chapterQuestions ?? subjectQuestions };
}
