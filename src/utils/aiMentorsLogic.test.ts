import test from 'node:test';
import assert from 'node:assert/strict';
import katex from 'katex';
import { BOARDLY_PLANS } from '../lib/planTier';
import {
  AI_DEPTHS,
  AI_MENTORS,
  AISHA_MENTOR_ID,
  calculateMessageCreditCost,
  detectPhysicsTemplate,
  extractStreamingPhysicsScene,
  getDepthBaseCostForMentor,
  getPktDateKey,
  getPktResetInfo,
  hashPhysicsQuestion,
  isPhysicsVisualQuery,
  parseStoredPhysicsScene,
  prepareApiContents,
  renderAiMarkdownWithKatex,
  stripLatexForSpeech,
  buildChatTitle,
  resolveMentorIdFromParam,
  resolveAiDepthExecution,
  trimContentsForDepth,
  validatePhysicsScene,
  FREE_AI_CREDITS_PER_MONTH,
  PRO_AI_CREDITS_PER_MONTH,
  PLUS_AI_CREDITS_PER_MONTH,
  FREE_AI_CREDITS_PER_DAY,
  PRO_AI_CREDITS_PER_DAY,
  PLUS_AI_CREDITS_PER_DAY,
  isMentorLockedForPlan,
  sanitizeTutorSvg,
  validateStructuredAiReply,
  extractSpokenFromMessage,
  DIAGRAM_WIDTH,
  DIAGRAM_HEIGHT,
  DIAGRAM_MIN_FONT,
  latexToSvgUnicode,
  validateAndCompileDiagram,
} from './aiMentorsLogic';
import {
  VOICE_ERROR_MESSAGES,
  isInAppBrowser,
  mapMicrophoneError,
  resolveVoiceLanguage,
} from './voiceInput';

test('shared ai-config limits and 6-mentor registry (protecting Aisha identity/position/avatar) match spec', () => {
  assert.equal(FREE_AI_CREDITS_PER_MONTH, 30);
  assert.equal(PRO_AI_CREDITS_PER_MONTH, 300);
  assert.equal(PLUS_AI_CREDITS_PER_MONTH, 800);
  assert.equal(FREE_AI_CREDITS_PER_MONTH, BOARDLY_PLANS.free.limits.aiCreditsPerMonth);
  assert.equal(PRO_AI_CREDITS_PER_MONTH, BOARDLY_PLANS.pro.limits.aiCreditsPerMonth);
  assert.equal(PLUS_AI_CREDITS_PER_MONTH, BOARDLY_PLANS.plus.limits.aiCreditsPerMonth);
  assert.equal(FREE_AI_CREDITS_PER_DAY, FREE_AI_CREDITS_PER_MONTH, 'Old export is a compatibility alias');
  assert.equal(PRO_AI_CREDITS_PER_DAY, PRO_AI_CREDITS_PER_MONTH);
  assert.equal(PLUS_AI_CREDITS_PER_DAY, PLUS_AI_CREDITS_PER_MONTH);

  assert.equal(AI_MENTORS.length, 6);
  const expectedAvatars = [
    '/ai/noor.webp',
    '/ai/zen.webp',
    '/ai/seher.webp',
    '/ai/hamza.webp',
    '/ai/mahnur.webp',
    '/ai/aisha.webp',
  ];
  AI_MENTORS.forEach((m, idx) => {
    assert.equal(m.id, idx);
    assert.equal(m.avatar, expectedAvatars[idx]);
    assert.ok(m.name.length > 0);
    assert.ok(m.role.length > 0);
    assert.ok((m.systemPrompt || '').length > 10);
  });

  // Protect Aisha's exact identity, role, avatar, and position in the picker
  const aisha = AI_MENTORS[AISHA_MENTOR_ID];
  assert.equal(aisha.id, 5);
  assert.equal(aisha.slug, 'aisha');
  assert.equal(aisha.name, 'Aisha');
  assert.equal(aisha.role, 'Visual Tutor');
  assert.equal(aisha.avatar, '/ai/aisha.webp');
  assert.ok((aisha.systemPrompt || '').includes('You are Aisha, a Visual Tutor'));
  assert.ok(!(aisha.systemPrompt || '').includes('My primary objective as Boardly AI Mentor'));
});

test('all 6 AI mentors honor all 4 answer depths with monotonic output budgets and provider-specific timeout policy', () => {
  assert.equal(AI_MENTORS.length, 6);
  assert.equal(AI_DEPTHS.length, 4);

  for (const mentor of AI_MENTORS) {
    const isAisha = mentor.id === AISHA_MENTOR_ID;
    const plans = AI_DEPTHS.map((depth) =>
      resolveAiDepthExecution({
        mentorId: mentor.id,
        depthId: depth.id,
        visualMode: isAisha,
        questionText: isAisha ? 'Explain projectile motion at 45 degrees' : '',
      })
    );

    const [quick, balanced, deep, max] = plans;

    // Every depth keeps the exact requested mentor & depth metadata
    plans.forEach((plan, depthIdx) => {
      assert.equal(plan.mentorId, mentor.id);
      assert.equal(plan.mentorName, mentor.name);
      assert.equal(plan.depthId, depthIdx);
      assert.ok(
        plan.systemInstruction.includes(mentor.name),
        `Prompt for ${mentor.name} must include mentor identity`
      );
    });

    // Strict monotonic output budgets: Quick <= Balanced <= Deep <= Max
    assert.ok(quick.maxOutputTokens <= balanced.maxOutputTokens);
    assert.ok(balanced.maxOutputTokens <= deep.maxOutputTokens);
    assert.ok(deep.maxOutputTokens <= max.maxOutputTokens);
    // Balanced text routes via FAST_MODEL and uses a shorter first-attempt deadline.
    // Aisha's visual path needs a longer balanced timeout. Both have explicit bounded deadlines.
    assert.deepEqual(plans.map(p => p.firstAttemptTimeoutMs),
      isAisha ? [14_000, 18_000, 24_000, 30_000] : [14_000, 9_000, 24_000, 30_000]);

    if (!isAisha) {
      // Mentors 0..4 honor role-locked JSON output, speed, credits, and depth logic
      plans.forEach((plan, depthIdx) => {
        assert.ok(plan.systemInstruction.includes('JSON'));
        assert.equal(plan.responseMimeType, 'application/json');
        assert.equal(plan.baseCost, AI_DEPTHS[depthIdx].baseCost);
      });
      assert.equal(quick.baseCost, 1);
      assert.equal(balanced.baseCost, 1);
      assert.equal(deep.baseCost, 3);
      assert.equal(max.baseCost, 5);

      assert.equal(quick.model, 'gemini-3.1-flash-lite');
      assert.equal(quick.thinkingLevel, 'MINIMAL');
      assert.equal(balanced.model, 'gemini-3.1-flash-lite');
      assert.equal(balanced.thinkingLevel, 'LOW');
      assert.equal(deep.model, 'gemini-4-hydrogen');
      assert.equal(deep.thinkingLevel, 'MEDIUM');
      assert.equal(max.model, 'gemini-4-hydrogen');
      assert.equal(max.thinkingLevel, 'HIGH');
      assert.ok(quick.maxHistoryMessages < balanced.maxHistoryMessages);
      assert.ok(balanced.maxHistoryMessages < deep.maxHistoryMessages);
    } else {
      // Aisha visual depth budgets: Quick 3/4096/2cr, Balanced 5/6144/4cr, Deep 8/8192/8cr, Max 12/10240/12cr
      assert.equal(quick.maxSteps, 3);
      assert.equal(quick.maxOutputTokens, 4096);
      assert.equal(quick.baseCost, 2);
      assert.equal(quick.model, 'gemini-3.1-flash-lite');
      assert.equal(quick.thinkingLevel, 'MINIMAL');
      assert.equal(quick.generationConfig.thinkingConfig?.thinkingLevel, 'MINIMAL');

      assert.equal(balanced.maxSteps, 5);
      assert.equal(balanced.maxOutputTokens, 6144);
      assert.equal(balanced.baseCost, 4);
      assert.equal(balanced.model, 'gemini-3.1-flash-lite');

      assert.equal(deep.maxSteps, 8);
      assert.equal(deep.maxOutputTokens, 8192);
      assert.equal(deep.baseCost, 8);

      assert.equal(max.maxSteps, 12);
      assert.equal(max.maxOutputTokens, 10240);
      assert.equal(max.baseCost, 12);

      // Aisha always keeps last 10 messages across all 4 depths
      plans.forEach((plan) => {
        assert.equal(plan.maxHistoryMessages, 10);
        assert.equal(plan.responseMimeType, 'application/json');
      });

      // Cache hit cost is flat 1 credit for Aisha
      assert.equal(getDepthBaseCostForMentor(AISHA_MENTOR_ID, 3, { visualMode: true, cacheHit: true }), 1);
    }
  }
});

test('Aisha name, avatar, role, and saved chat history (including physics whiteboard scene) survive reload round-trip', () => {
  const sampleScene = {
    title: 'Projectile Motion at 45°',
    steps: [
      {
        narration: 'Launch the ball with initial speed u at angle 45 degrees.',
        equation: 'v_x = u \\cos 45^\\circ, \\; v_y = u \\sin 45^\\circ',
        shapes: [
          { type: 'line', x1: 30, y1: 205, x2: 370, y2: 205, stroke: '#475569' },
          { type: 'arrow', x1: 50, y1: 205, x2: 115, y2: 140, stroke: '#e11d48', label: 'u' },
          { type: 'circle', cx: 50, cy: 205, r: 8, stroke: '#0ea5e9', fill: '#bae6fd' },
        ],
      },
      {
        narration: 'Gravity pulls it along a symmetric parabolic trajectory to range R.',
        equation: 'R = \\frac{u^2 \\sin 2\\theta}{g}',
        shapes: [
          { type: 'line', x1: 30, y1: 205, x2: 370, y2: 205, stroke: '#475569' },
          { type: 'curve', points: [[50, 205], [200, 55], [350, 205]], stroke: '#0ea5e9' },
          { type: 'label', x: 200, y: 42, text: 'Max Height H', color: '#0f172a' },
        ],
      },
    ],
  };

  // Simulate saving a chat to localStorage/Firestore and reloading
  const serializedChat = JSON.stringify({
    id: 'chat_aisha_reload_1',
    mentor: AISHA_MENTOR_ID,
    title: 'Projectile Motion at 45°',
    updatedAt: 1764000000000,
    messages: [
      { role: 'user', text: 'Explain projectile motion at 45 degrees' },
      { role: 'model', text: JSON.stringify(sampleScene) },
    ],
  });

  const reloaded = JSON.parse(serializedChat);
  const mentorAfterReload = AI_MENTORS[reloaded.mentor];
  assert.equal(mentorAfterReload.name, 'Aisha');
  assert.equal(mentorAfterReload.avatar, '/ai/aisha.webp');
  assert.equal(mentorAfterReload.role, 'Visual Tutor');
  assert.equal(reloaded.messages.length, 2);

  const restoredScene = parseStoredPhysicsScene(reloaded.messages[1].text);
  assert.ok(restoredScene, 'Reloaded Aisha physics scene must parse cleanly');
  assert.equal(restoredScene?.title, 'Projectile Motion at 45°');
  assert.equal(restoredScene?.steps.length, 2);
  assert.equal(restoredScene?.steps[1].shapes[1].type, 'curve');
});

test('Aisha physics schema validation, incremental streaming step parser, caching hash, query classifier, and 7 templates', () => {
  // Streaming incremental extraction draws Step 1 before Step 2 finishes
  const partialStream =
    '{"title":"Free Fall","steps":[{"narration":"Drop ball from rest.","equation":"v = gt","shapes":[{"type":"circle","cx":200,"cy":50,"r":10,"stroke":"#0ea5e9"}]},{"narration":"Accelerating down';
  const partial = extractStreamingPhysicsScene(partialStream, 5);
  assert.ok(partial);
  assert.equal(partial?.title, 'Free Fall');
  assert.equal(partial?.steps.length, 1);
  assert.equal(partial?.isComplete, false);

  // Invalid scene rejected strictly (never charged)
  assert.equal(validatePhysicsScene('not json at all', 5).valid, false);
  assert.equal(validatePhysicsScene('{"title":"No steps","steps":[]}', 5).valid, false);
  assert.equal(
    validatePhysicsScene('{"title":"Bad shape","steps":[{"narration":"Hi","equation":"","shapes":[{"type":"invalid"}]}]}', 5).valid,
    false
  );

  // Normalization & cache hash deterministic across punctuation/case/whitespace
  const h1 = hashPhysicsQuestion('Explain Projectile Motion! ', 1);
  const h2 = hashPhysicsQuestion('explain   projectile motion?', 1);
  const h3 = hashPhysicsQuestion('explain projectile motion', 2);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);

  // Greetings stay text; physics questions trigger visual mode
  assert.equal(isPhysicsVisualQuery('Salam!'), false);
  assert.equal(isPhysicsVisualQuery('hi how are you?'), false);
  assert.equal(isPhysicsVisualQuery('Explain projectile motion at 30 degrees'), true);
  assert.equal(isPhysicsVisualQuery('Calculate bending moment of a truck on a bridge'), true);

  // All 7 starter templates match cleanly
  assert.equal(detectPhysicsTemplate('projectile launch angle range').key, 'projectile_motion');
  assert.equal(detectPhysicsTemplate('object dropped in free fall').key, 'free_fall');
  assert.equal(detectPhysicsTemplate('truck on bridge bending moment').key, 'bridge_bending_moment');
  assert.equal(detectPhysicsTemplate('water filling a cone tank rate graph').key, 'tank_filling_rate');
  assert.equal(detectPhysicsTemplate('velocity-time graph and distance-time graph').key, 'kinematics_graphs');
  assert.equal(detectPhysicsTemplate('block on an inclined plane with friction').key, 'inclined_plane');
  assert.equal(detectPhysicsTemplate('series and parallel resistor circuit').key, 'simple_circuits');
  assert.equal(detectPhysicsTemplate('quantum tunneling barrier').key, 'free_compose');
});

test('voice input error mapper returns exact friendly message for every microphone error type and in-app browser', () => {
  assert.equal(
    mapMicrophoneError({ name: 'NotAllowedError' }).message,
    VOICE_ERROR_MESSAGES.notAllowed
  );
  assert.equal(
    mapMicrophoneError({ name: 'PermissionDeniedError' }).message,
    VOICE_ERROR_MESSAGES.notAllowed
  );
  assert.equal(
    mapMicrophoneError({ name: 'NotFoundError' }).message,
    VOICE_ERROR_MESSAGES.notFound
  );
  assert.equal(
    mapMicrophoneError({ name: 'NotReadableError' }).message,
    VOICE_ERROR_MESSAGES.notReadable
  );
  assert.equal(
    mapMicrophoneError(
      { name: 'NotAllowedError' },
      { userAgent: 'Mozilla/5.0 Instagram 312.0' }
    ).message,
    VOICE_ERROR_MESSAGES.inAppBrowser
  );
  assert.equal(
    mapMicrophoneError({ name: 'SomeUnknownErr' }, { logToConsole: false }).message,
    VOICE_ERROR_MESSAGES.generic
  );
  assert.equal(isInAppBrowser('Mozilla/5.0 Instagram 312.0'), true);
  assert.equal(isInAppBrowser('Mozilla/5.0 WhatsApp/2.24'), true);
  assert.equal(isInAppBrowser('Mozilla/5.0 Chrome/126.0.0.0 Mobile Safari/537.36'), false);

  assert.equal(resolveVoiceLanguage({ draftText: 'فزکس کا سوال' }), 'ur-PK');
  assert.equal(resolveVoiceLanguage({ preferredLang: 'en-PK', draftText: 'Find acceleration' }), 'en-PK');
});

test('trimContentsForDepth caps turns per depth and keeps user-first invariant', () => {
  const longThread = [
    { role: 'user' as const, parts: [{ text: 'Q1' }] },
    { role: 'model' as const, parts: [{ text: 'A1' }] },
    { role: 'user' as const, parts: [{ text: 'Q2' }] },
    { role: 'model' as const, parts: [{ text: 'A2' }] },
    { role: 'user' as const, parts: [{ text: 'Q3' }] },
    { role: 'model' as const, parts: [{ text: 'A3' }] },
    { role: 'user' as const, parts: [{ text: 'Q4' }] },
  ];

  const quickTrimmed = trimContentsForDepth(longThread, 4);
  assert.ok(quickTrimmed.length <= 4);
  assert.equal(quickTrimmed[0].role, 'user');
  assert.equal(quickTrimmed[quickTrimmed.length - 1].parts[0].text, 'Q4');
});

test('calculateMessageCreditCost matches depth, text, photo, PDF, history, and Aisha visual credit rules', () => {
  // Quick / Balanced short message (mentors 0..4)
  assert.equal(
    calculateMessageCreditCost({ depth: 0, textLength: 50, photoCount: 0, pdfCount: 0, historyMessageCount: 0 }).total,
    1
  );
  assert.equal(
    calculateMessageCreditCost({ depth: 1, textLength: 399, photoCount: 0, pdfCount: 0, historyMessageCount: 7 }).total,
    1
  );

  // Aisha visual credits: Quick=2, Balanced=4, Deep=8, Max=12, Cache hit=1
  assert.equal(calculateMessageCreditCost({ depth: 0, mentorId: AISHA_MENTOR_ID, visualMode: true, textLength: 40 }).total, 2);
  assert.equal(calculateMessageCreditCost({ depth: 1, mentorId: AISHA_MENTOR_ID, visualMode: true, textLength: 40 }).total, 4);
  assert.equal(calculateMessageCreditCost({ depth: 2, mentorId: AISHA_MENTOR_ID, visualMode: true, textLength: 40 }).total, 8);
  assert.equal(calculateMessageCreditCost({ depth: 3, mentorId: AISHA_MENTOR_ID, visualMode: true, textLength: 40 }).total, 12);
  assert.equal(calculateMessageCreditCost({ depth: 3, mentorId: AISHA_MENTOR_ID, visualMode: true, cacheHit: true, textLength: 40 }).total, 1);

  // Text extra: +1 per 400 chars, capped at +3
  assert.equal(
    calculateMessageCreditCost({ depth: 1, textLength: 400 }).textExtra,
    1
  );
  assert.equal(
    calculateMessageCreditCost({ depth: 1, textLength: 2500 }).textExtra,
    3
  );

  // Deep = 3, Max = 5 (mentors 0..4)
  assert.equal(
    calculateMessageCreditCost({ depth: 2, textLength: 100 }).total,
    3
  );
  assert.equal(
    calculateMessageCreditCost({ depth: 3, textLength: 100 }).total,
    5
  );

  // Combined: Deep(3) + 800 chars(+2) + 2 photos(+2) + 1 PDF(+2) + 16 msgs(+2) = 11
  const combined = calculateMessageCreditCost({
    depth: 2,
    textLength: 850,
    photoCount: 2,
    pdfCount: 1,
    historyMessageCount: 16,
  });
  assert.equal(combined.baseCost, 3);
  assert.equal(combined.textExtra, 2);
  assert.equal(combined.photoExtra, 2);
  assert.equal(combined.pdfExtra, 2);
  assert.equal(combined.historyExtra, 2);
  assert.equal(combined.total, 11);

  // History capped at +3 even at 40 messages
  assert.equal(
    calculateMessageCreditCost({ depth: 0, textLength: 10, historyMessageCount: 40 }).historyExtra,
    3
  );
});

test('PKT date key and midnight reset calculation', () => {
  const ms1 = Date.UTC(2026, 4, 10, 18, 30, 0);
  assert.equal(getPktDateKey(ms1), '2026-05-10');
  const reset1 = getPktResetInfo(ms1);
  assert.equal(reset1.dateKey, '2026-05-10');
  assert.equal(reset1.hoursLeft, 0);
  assert.equal(reset1.minutesLeft, 30);
  assert.equal(reset1.countdownLabel, '30m');

  const ms2 = Date.UTC(2026, 4, 10, 19, 5, 0);
  assert.equal(getPktDateKey(ms2), '2026-05-11');
});

test('prepareApiContents trims to 12, merges same-role, drops greetings/errors, starts with user', () => {
  const input = [
    { role: 'model' as const, text: 'Assalam-o-Alaikum!', isGreeting: true },
    { role: 'model' as const, text: 'orphan model message' },
    { role: 'user' as const, text: 'Q1' },
    { role: 'user' as const, text: 'Q1 follow-up' },
    { role: 'model' as const, text: 'A1' },
    { role: 'model' as const, text: 'Network error', isError: true },
    { role: 'user' as const, text: 'Q2' },
  ];

  const prepared = prepareApiContents(input, 12);
  assert.equal(prepared.length, 3);
  assert.equal(prepared[0].role, 'user');
  assert.equal(prepared[0].parts.length, 2);
  assert.equal(prepared[1].role, 'model');
  assert.equal(prepared[2].role, 'user');
  assert.equal(prepared[2].parts[0].text, 'Q2');
});

test('renderAiMarkdownWithKatex renders display/inline math, escapes HTML, and renders markdown tables', () => {
  const sample = [
    '### Quadratic Formula',
    'Solve $ax^2 + bx + c = 0$:',
    '$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$',
    '<script>alert(1)</script>',
    '',
    '| Variable | Value |',
    '| --- | --- |',
    '| $a$ | **1** |',
    '| $b$ | `-3` |',
  ].join('\n');

  const html = renderAiMarkdownWithKatex(sample, katex);
  assert.ok(html.includes('class="katex"'), 'Expected KaTeX rendered output');
  assert.ok(html.includes('ai-math-display'), 'Expected display math wrapper');
  assert.ok(!html.includes('<script>'), 'Expected raw script tags to be escaped');
  assert.ok(html.includes('&lt;script&gt;'), 'Expected escaped script text');
  assert.ok(html.includes('<table class="ai-md-table">'), 'Expected real HTML table');
  assert.ok(html.includes('ai-table-scroll-wrap'), 'Expected scrollable table wrapper');
  assert.ok(html.includes('<strong>1</strong>'), 'Expected bold cell text');
  assert.ok(html.includes('<code class="ai-inline-code">-3</code>'), 'Expected inline code');
});

test('stripLatexForSpeech strips math delimiters and markdown cleanly', () => {
  const spoken = stripLatexForSpeech('Use $\\frac{1}{2} mv^2$ and **bold** $\\ce{H2O}$.');
  assert.ok(spoken.includes('1 over 2'));
  assert.ok(spoken.includes('H2O'));
  assert.ok(!spoken.includes('$'));
  assert.ok(!spoken.includes('**'));
});

test('mentor slug/alias resolution (all 6 mentors including Aisha) and chat title truncation', () => {
  assert.equal(resolveMentorIdFromParam('noor'), 0);
  assert.equal(resolveMentorIdFromParam('Zain'), 1);
  assert.equal(resolveMentorIdFromParam('zen'), 1);
  assert.equal(resolveMentorIdFromParam('sehar'), 2);
  assert.equal(resolveMentorIdFromParam('seher'), 2);
  assert.equal(resolveMentorIdFromParam('hamza'), 3);
  assert.equal(resolveMentorIdFromParam('mahnoor'), 4);
  assert.equal(resolveMentorIdFromParam('mahnur'), 4);
  assert.equal(resolveMentorIdFromParam('aisha'), 5);
  assert.equal(resolveMentorIdFromParam('Ayesha'), 5);
  assert.equal(resolveMentorIdFromParam('5'), 5);
  assert.equal(resolveMentorIdFromParam('unknown'), 0);

  const longTitle = buildChatTitle('Explain Kirchhoff voltage law and solve this 3-loop circuit problem in detail please');
  assert.ok(longTitle.length <= 48);
});

test('mentor plan locking enforces Free (Noor/Zain/Sehar), Pro (Hamza/Mahnoor), Plus (Aisha), and Unlimited bypass', () => {
  // Free plan
  assert.equal(isMentorLockedForPlan(0, 'free', false), false);
  assert.equal(isMentorLockedForPlan(1, 'free', false), false);
  assert.equal(isMentorLockedForPlan(2, 'free', false), false);
  assert.equal(isMentorLockedForPlan(3, 'free', false), true);
  assert.equal(isMentorLockedForPlan(4, 'free', false), true);
  assert.equal(isMentorLockedForPlan(5, 'free', false), true);

  // Pro plan
  assert.equal(isMentorLockedForPlan(3, 'pro', false), false);
  assert.equal(isMentorLockedForPlan(4, 'pro', false), false);
  assert.equal(isMentorLockedForPlan(5, 'pro', false), true);

  // Plus plan & Superadmin unlimited
  assert.equal(isMentorLockedForPlan(5, 'plus', false), false);
  assert.equal(isMentorLockedForPlan(5, 'free', true), false);
});

test('sanitizeTutorSvg accepts clean static SVG and strips dangerous XSS/external constructs', () => {
  const clean =
    '<svg class="bai-dg" viewBox="0 0 380 300" xmlns="http://www.w3.org/2000/svg"><g class="bai-fi" style="--d:0.2s"><line x1="20" y1="260" x2="360" y2="260" stroke="var(--ink)" stroke-width="2"/><circle cx="190" cy="140" r="24" fill="#0891b2"/><text x="190" y="145" text-anchor="middle" fill="var(--ink)">Cell</text></g></svg>';
  const okRes = sanitizeTutorSvg(clean);
  assert.equal(okRes.valid, true);
  assert.ok(okRes.svg?.includes('viewBox="0 0 380 300"'));
  assert.ok(okRes.svg?.includes('Cell'));

  // Malicious SVG with script, foreignObject, onload, and javascript href must be stripped while keeping safe shapes
  const evil =
    '<svg viewBox="0 0 380 300" onload="alert(1)"><script>alert(2)</script><foreignObject><div>xss</div></foreignObject><image href="https://evil.test/x.png"/><a href="javascript:alert(3)"><rect width="10" height="10"/></a><line x1="10" y1="200" x2="370" y2="200" stroke="#0891b2"/><circle cx="50" cy="50" r="20" onclick="steal()" fill="#d71921"/></svg>';
  const sanitizedEvil = sanitizeTutorSvg(evil);
  assert.equal(sanitizedEvil.valid, true);
  assert.ok(!sanitizedEvil.svg?.includes('<script'));
  assert.ok(!sanitizedEvil.svg?.includes('foreignObject'));
  assert.ok(!sanitizedEvil.svg?.includes('<image'));
  assert.ok(!sanitizedEvil.svg?.includes('onload'));
  assert.ok(!sanitizedEvil.svg?.includes('onclick'));
  assert.ok(!sanitizedEvil.svg?.includes('javascript:'));
  assert.ok(sanitizedEvil.svg?.includes('<circle'));

  // SVG containing ONLY forbidden content fails strictly
  const onlyEvil =
    '<svg viewBox="0 0 380 300"><script>alert(1)</script><foreignObject><div>xss</div></foreignObject></svg>';
  assert.equal(sanitizeTutorSvg(onlyEvil).valid, false);

  // Non-SVG string fails strictly
  assert.equal(sanitizeTutorSvg('<div>not an svg</div>').valid, false);
});

test('validateStructuredAiReply validates all 7 structured mentor schemas, rejects role mismatches, and extracts clean spoken text', () => {
  // 0: Noor (doubt)
  const doubtRaw = JSON.stringify({
    type: 'doubt',
    answer: '$x = 5$',
    steps: ['Subtract $3$ from both sides: $2x = 10$.', 'Divide by $2$: $x = 5$.'],
    spoken: 'Subtract 3 from both sides, then divide by 2. The answer is x equals 5.',
  });
  const doubtRes = validateStructuredAiReply(doubtRaw, { mentorId: 0, latestUserText: 'Solve 2x+3=13' });
  assert.equal(doubtRes.valid, true);
  assert.equal(doubtRes.payload?.type, 'doubt');
  assert.equal(extractSpokenFromMessage(JSON.stringify(doubtRes.payload)), 'Subtract 3 from both sides, then divide by 2. The answer is x equals 5.');

  // Role mismatch rejected (Zain returning doubt instead of mcq/redirect)
  const mismatch = validateStructuredAiReply(doubtRaw, { mentorId: 1, latestUserText: 'Quiz me' });
  assert.equal(mismatch.valid, false);

  // 1: Zain (mcq)
  const mcqRes = validateStructuredAiReply(
    JSON.stringify({
      type: 'mcq',
      topic: 'Optics',
      questions: [
        {
          q: 'Which lens corrects myopia?',
          options: ['Convex', 'Concave', 'Plane', 'Cylindrical'],
          answer: 1,
          why: 'A concave lens diverges rays before they reach the retina.',
        },
      ],
      spoken: 'Here is a quick question on optics.',
    }),
    { mentorId: 1, latestUserText: 'Quiz me on optics' }
  );
  assert.equal(mcqRes.valid, true);

  // 2: Sehar (plan)
  const planRes = validateStructuredAiReply(
    JSON.stringify({
      type: 'plan',
      title: '3-Day Chemistry Plan',
      days: [
        { day: 'Day 1', task: 'Mole concept & stoichiometry MCQs', duration: '90m' },
      ],
      spoken: 'I built a 3-day chemistry study plan for you.',
    }),
    { mentorId: 2, latestUserText: 'Make a 3 day chemistry plan' }
  );
  assert.equal(planRes.valid, true);

  // 3: Hamza (concept)
  const conceptRes = validateStructuredAiReply(
    JSON.stringify({
      type: 'concept',
      topic: 'Osmosis',
      bigIdea: 'Water moves across a semi-permeable membrane toward higher solute concentration.',
      analogy: 'Think of water rushing to dilute a very salty soup.',
      points: ['Requires semi-permeable membrane', 'Passive process', 'Moves down water potential gradient'],
      commonMistake: 'Confusing solute movement with solvent movement.',
      checkQuestion: 'Does osmosis use ATP?',
      checkAnswer: 'No, it is passive transport.',
      spoken: 'Osmosis is passive water movement across a semi-permeable membrane.',
    }),
    { mentorId: 3, latestUserText: 'Explain osmosis' }
  );
  assert.equal(conceptRes.valid, true);

  // 4: Mahnoor (admission)
  const admRes = validateStructuredAiReply(
    JSON.stringify({
      type: 'admission',
      title: 'NUST NET Merit',
      summary: 'NUST uses Matric, FSc, and NET scores.',
      calculator: {
        label: 'NUST Aggregate',
        weights: { matric: 10, fsc: 15, test: 75 },
        defaults: { matric: 90, fsc: 85, test: 75 },
      },
      steps: ['Register on ugadmissions.nust.edu.pk', 'Check current dates on the official site.'],
      source: 'NUST official portal (ugadmissions.nust.edu.pk)',
      spoken: 'Here is the NUST aggregate calculator and steps.',
    }),
    { mentorId: 4, latestUserText: 'NUST merit formula' }
  );
  assert.equal(admRes.valid, true);

  // 5: Aisha (visual - non-physics Biology works too!)
  const visualRes = validateStructuredAiReply(
    JSON.stringify({
      type: 'visual',
      subject: 'Biology',
      title: 'Animal Cell',
      svg: '<svg class="bai-dg" viewBox="0 0 380 300"><circle cx="190" cy="150" r="90" fill="none" stroke="#0891b2" stroke-width="3"/><circle cx="190" cy="150" r="28" fill="#d71921"/></svg>',
      legend: [{ label: 'Nucleus', color: '#d71921' }],
      steps: ['Outer boundary is the plasma membrane.', 'Center holds the nucleus containing DNA.'],
      answer: 'Eukaryotic animal cell lacks a cell wall.',
      spoken: 'Here is a labeled diagram of an animal cell.',
    }),
    { mentorId: 5, latestUserText: 'Draw an animal cell' }
  );
  assert.equal(visualRes.valid, true);
  assert.ok(!extractSpokenFromMessage(JSON.stringify(visualRes.payload)).includes('<svg'));

  // Scope guard redirect accepted on any mentor
  const redirRes = validateStructuredAiReply(
    JSON.stringify({
      type: 'redirect',
      targetMentor: 4,
      message: 'For NUST admissions, ask Mahnoor, your Admissions Guide.',
      originalQuestion: 'What is NUST merit?',
      spoken: 'Mahnoor handles admissions. Tap to ask her.',
    }),
    { mentorId: 0, latestUserText: 'What is NUST merit?' }
  );
  assert.equal(redirRes.valid, true);
  assert.equal(redirRes.payload?.type, 'redirect');
});

test('BUG 2 regression: 3 sample diagrams (flowchart, labeled biology diagram, graph) sanitize cleanly with transforms, text anchoring, styles, and responsive viewBox preserved', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  // 1. Sample Flowchart: translated groups, inline text-anchor/dominant-baseline/fill:none styles, and arrow markers
  const flowchartSvg = `<svg width="640" height="420" viewBox="0 0 380 300" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <marker id="fc-arrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto" markerUnits="strokeWidth">
        <polygon points="0,0 8,4 0,8" fill="var(--ink)"/>
      </marker>
    </defs>
    <g class="bai-fi" transform="translate(90, 24)" style="--d:0s">
      <rect x="0" y="0" width="200" height="48" rx="12" style="fill:none;stroke:#2f6bff;stroke-width:2.5"/>
      <text x="100" y="24" style="text-anchor:middle;dominant-baseline:central;font-size:13px;font-weight:700;fill:var(--ink)">1. Input Stimulus</text>
    </g>
    <line x1="190" y1="72" x2="190" y2="122" stroke="var(--ink)" stroke-width="2" marker-end="url(#fc-arrow)"/>
    <g class="bai-fi" transform="translate(90, 126)" style="--d:0.15s;transform:translateX(999px)">
      <rect x="0" y="0" width="200" height="52" rx="12" style="fill:none;stroke:#16a34a;stroke-width:2.5"/>
      <text x="100" y="26" style="text-anchor:middle;dominant-baseline:central;font-size:13px;font-weight:700;fill:var(--ink)">2. Decision Gate</text>
    </g>
    <line x1="190" y1="178" x2="190" y2="226" stroke="var(--ink)" stroke-width="2" marker-end="url(#fc-arrow)"/>
    <g class="bai-fi" transform="translate(90, 230)" style="--d:0.3s">
      <rect x="0" y="0" width="200" height="44" rx="12" style="fill:none;stroke:#d71921;stroke-width:2.5"/>
      <text x="100" y="22" style="text-anchor:middle;dominant-baseline:central;font-size:13px;font-weight:700;fill:var(--ink)">3. Output Action</text>
    </g>
  </svg>`;

  const fcRes = sanitizeTutorSvg(flowchartSvg);
  assert.equal(fcRes.valid, true);
  assert.ok(fcRes.svg, 'Flowchart SVG should sanitize cleanly');
  assert.ok(!/<svg[^>]*\bwidth=/.test(fcRes.svg), 'Root width must be stripped for responsive scaling');
  assert.ok(!/<svg[^>]*\bheight=/.test(fcRes.svg), 'Root height must be stripped for responsive scaling');
  assert.ok(fcRes.svg.includes('viewBox="0 0 380 300"'));
  assert.ok(fcRes.svg.includes('preserveAspectRatio="xMidYMid meet"'));
  assert.ok(fcRes.svg.includes('markerUnits="strokeWidth"'));
  assert.ok(fcRes.svg.includes('marker-end="url(#fc-arrow)"'));
  assert.ok(fcRes.svg.includes('transform="translate(90, 24)"'));
  assert.ok(fcRes.svg.includes('fill:none;stroke:#2f6bff;stroke-width:2.5'));
  assert.ok(fcRes.svg.includes('text-anchor:middle;dominant-baseline:central'));
  assert.ok(!fcRes.svg.includes('translateX(999px)'), 'Inline CSS transform must still be blocked');

  // 2. Sample Labeled Biology Diagram: central cell anatomy + left/right leader callouts + viewBox synthesized from root width/height when omitted
  const biologySvg = `<svg width="420" height="320">
    <g class="bai-fi" style="--d:0s">
      <ellipse cx="210" cy="160" rx="84" ry="102" fill="none" stroke="#0891b2" stroke-width="3"/>
      <circle cx="210" cy="148" r="28" fill="none" stroke="#d71921" stroke-width="2.5"/>
      <ellipse cx="178" cy="212" rx="22" ry="11" fill="none" stroke="#f59e0b" stroke-width="2"/>
    </g>
    <g class="bai-fi" style="--d:0.2s">
      <line x1="126" y1="110" x2="88" y2="110" stroke="var(--mut)" stroke-width="1.5"/>
      <text x="84" y="110" text-anchor="end" dominant-baseline="central" font-size="12" font-weight="700" fill="var(--ink)">Membrane</text>
      <line x1="238" y1="148" x2="312" y2="148" stroke="var(--mut)" stroke-width="1.5"/>
      <text x="316" y="148" text-anchor="start" dominant-baseline="central" font-size="12" font-weight="700" fill="#d71921">Nucleus</text>
      <line x1="200" y1="212" x2="312" y2="218" stroke="var(--mut)" stroke-width="1.5"/>
      <text x="316" y="218" text-anchor="start" dominant-baseline="central" font-size="12" font-weight="700" fill="#f59e0b">Mitochondrion</text>
    </g>
  </svg>`;

  const bioRes = sanitizeTutorSvg(biologySvg);
  assert.equal(bioRes.valid, true);
  assert.ok(bioRes.svg, 'Biology SVG should sanitize cleanly');
  assert.ok(bioRes.svg.includes('viewBox="0 0 420 320"'), 'Missing viewBox should synthesize from root width/height');
  assert.ok(!/<svg[^>]*\bwidth=/.test(bioRes.svg));
  assert.ok(bioRes.svg.includes('preserveAspectRatio="xMidYMid meet"'));
  assert.ok(bioRes.svg.includes('text-anchor="end"'));
  assert.ok(bioRes.svg.includes('text-anchor="start"'));
  assert.ok(bioRes.svg.includes('dominant-baseline="central"'));
  assert.ok(bioRes.svg.includes('Mitochondrion'));

  // 3. Sample Graph: axes, dashed grid, plotted curve with inline fill:none, and rotated y-axis title on .bai-fi
  const graphSvg = `<svg class="bai-dg" viewBox="0 0 380 300">
    <g class="bai-fi" style="--d:0s">
      <line x1="56" y1="252" x2="352" y2="252" stroke="var(--ink)" stroke-width="2"/>
      <line x1="56" y1="252" x2="56" y2="28" stroke="var(--ink)" stroke-width="2"/>
      <line x1="56" y1="140" x2="352" y2="140" stroke="var(--mut)" stroke-width="1" stroke-dasharray="4 4"/>
    </g>
    <g class="bai-fi" style="--d:0.16s">
      <path d="M 56 252 Q 160 190 340 46" style="fill:none;stroke:#d71921;stroke-width:3;stroke-linecap:round"/>
      <text x="204" y="282" text-anchor="middle" font-size="13" font-weight="700" fill="var(--ink)">Time (s)</text>
      <text class="bai-fi" transform="rotate(-90 18 140)" x="18" y="140" text-anchor="middle" style="--d:0.24s;font-size:13px;font-weight:700;fill:var(--ink)">Velocity (m/s)</text>
    </g>
  </svg>`;

  const graphWrap = validateStructuredAiReply(
    JSON.stringify({
      type: 'visual',
      subject: 'Physics',
      title: 'Velocity-Time Graph',
      svg: graphSvg,
      legend: [{ label: 'Uniform acceleration', color: '#d71921' }],
      steps: ['Slope of $v$-$t$ graph gives acceleration $a = \\Delta v / \\Delta t$.'],
      answer: '$a = \\text{slope}$',
      spoken: 'The velocity-time graph shows constant acceleration.',
    }),
    { mentorId: 5, latestUserText: 'Draw a velocity time graph' }
  );
  assert.equal(graphWrap.valid, true);
  assert.ok(graphWrap.payload && 'svg' in graphWrap.payload && typeof graphWrap.payload.svg === 'string');
  const svgGraph = graphWrap.payload.svg;
  assert.ok(svgGraph.includes('transform="rotate(-90 18 140)"'));
  assert.ok(svgGraph.includes('fill:none;stroke:#d71921;stroke-width:3;stroke-linecap:round'));
  assert.ok(svgGraph.includes('--d:0.24s;font-size:13px;font-weight:700;fill:var(--ink)'));

  // Verify boardlyAi.css @keyframes bai-dfi never animates CSS transform (which overrides SVG transform attributes)
  const cssPath = path.resolve(process.cwd(), 'src/components/ai/boardlyAi.css');
  const cssContent = fs.readFileSync(cssPath, 'utf8');
  const dfiMatch = cssContent.match(/@keyframes\s+bai-dfi\s*\{[\s\S]*?\}\s*\}/);
  assert.ok(dfiMatch, 'Expected @keyframes bai-dfi in boardlyAi.css');
  assert.ok(!/transform\s*:/i.test(dfiMatch[0]), '@keyframes bai-dfi must not animate CSS transform on SVG elements');
  assert.ok(
    /\.diagram-svg\s*\*\s*\{[\s\S]*?transform:\s*none\s*!important;[\s\S]*?position:\s*static\s*!important;/.test(
      cssContent
    ),
    'Expected scoped .diagram-svg * CSS reset in boardlyAi.css'
  );
});

test('Unified 800x600 diagram engine: LaTeX->Unicode conversion, outlier re-anchoring, validation fallback, and all 8 cross-subject diagrams on 360px mobile', () => {
  // 0. LaTeX -> Unicode unit assertions (including pendulum symptoms & chemistry)
  assert.equal(latexToSvgUnicode('$mg \\sin\\theta$'), 'mg sin θ');
  assert.equal(latexToSvgUnicode('\\theta = 30\\degree'), 'θ = 30°');
  assert.equal(latexToSvgUnicode('y = x^2 + R_1'), 'y = x² + R₁');
  assert.equal(latexToSvgUnicode('\\Delta H < 0, E_a'), 'Δ H < 0, Eₐ');
  assert.equal(latexToSvgUnicode('\\ce{H2O} \\rightarrow \\ce{H2} + O_2'), 'H₂O → H₂ + O₂');
  assert.equal(latexToSvgUnicode('\\alpha, \\beta, \\gamma, \\omega, \\pi, \\mu, \\lambda, \\times'), 'α, β, γ, ω, π, μ, λ, ×');
  assert.ok(!latexToSvgUnicode('$mg \\cos\\theta$').includes('\\'));
  assert.ok(!latexToSvgUnicode('$mg \\cos\\theta$').includes('$'));

  // Helper verifying every universal invariant across all 8 diagrams (including 360px phone screen scaling)
  const PHONE_360_SVG_WIDTH = 286; // 360px viewport - 32px msgs padding - 30px avatar - 10px gap - 2px border
  const assertDiagramClean = (name: string, diagram: Record<string, any>) => {
    const res = validateAndCompileDiagram(diagram);
    assert.equal(res.valid, true, `${name}: expected valid diagram, got error: ${res.error}`);
    assert.ok(res.svg, `${name}: expected compiled SVG`);

    // 1. Single 800x600 coordinate system, preserveAspectRatio, zero transforms
    assert.ok(
      res.svg.includes(`class="diagram-svg bai-dg" viewBox="0 0 ${DIAGRAM_WIDTH} ${DIAGRAM_HEIGHT}" preserveAspectRatio="xMidYMid meet"`),
      `${name}: must use single 800x600 viewBox + preserveAspectRatio + diagram-svg class`
    );
    assert.ok(!/\btransform\s*=/.test(res.svg), `${name}: must have zero SVG transform attributes`);

    // 2. Zero raw LaTeX in SVG text nodes
    const textMatches = Array.from(res.svg.matchAll(/<(?:text|tspan)\b[^>]*>([^<]+)<\/(?:text|tspan)>/g));
    assert.ok(textMatches.length >= 2, `${name}: expected labeled text nodes`);
    for (const m of textMatches) {
      const txt = m[1];
      assert.ok(!txt.includes('\\'), `${name}: raw LaTeX backslash leaked in label "${txt}"`);
      assert.ok(!txt.includes('$'), `${name}: raw LaTeX $ leaked in label "${txt}"`);
    }

    // 3. Strict 5-layer draw order: background < structure < shapes < arrows < labels
    const layerOrder = ['background', 'structure', 'shapes', 'arrows', 'labels']
      .map((l) => res.svg!.indexOf(`data-layer="${l}"`))
      .filter((idx) => idx >= 0);
    for (let i = 1; i < layerOrder.length; i++) {
      assert.ok(layerOrder[i] > layerOrder[i - 1], `${name}: draw order layers out of sequence`);
    }

    // 4. Every label strictly inside 800x600 bounds AND >= 12px after scaling at 360px phone width
    const rects = res.labelRects || [];
    for (const r of rects) {
      assert.ok(r.x >= 0 && r.x + r.w <= DIAGRAM_WIDTH, `${name}: label "${r.text}" clips horizontally (${r.x}..${r.x + r.w})`);
      assert.ok(r.y >= 0 && r.y + r.h <= DIAGRAM_HEIGHT, `${name}: label "${r.text}" clips vertically (${r.y}..${r.y + r.h})`);
      const scaledPx = r.fontSize * (PHONE_360_SVG_WIDTH / DIAGRAM_WIDTH);
      assert.ok(
        scaledPx >= 12 && r.fontSize >= DIAGRAM_MIN_FONT,
        `${name}: label "${r.text}" scales to ${scaledPx.toFixed(2)}px (< 12px) on 360px phone`
      );
    }

    // 5. Zero severe label-to-label overlaps
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(
          !(ox > 4 && oy > 4),
          `${name}: labels "${a.text}" and "${b.text}" overlap (${ox.toFixed(1)}x${oy.toFixed(1)})`
        );
      }
    }

    return res;
  };

  // ── 1. Simple pendulum with forces (raw LaTeX intentionally passed to verify auto-conversion + collinear T offset) ──
  const pendulumRes = assertDiagramClean('1. Simple Pendulum', {
    width: 800,
    height: 600,
    title: 'Simple Pendulum Forces',
    points: {
      pivot: [400, 75],
      bob: [545, 355],
      eq: [400, 355],
    },
    elements: [
      { kind: 'ceiling', at: 'pivot', color: 'ink' },
      { kind: 'line', from: 'pivot', to: 'eq', dashed: true, color: 'muted', layer: 'background' },
      { kind: 'line', from: 'pivot', to: 'bob', color: 'ink', strokeWidth: 4, label: 'L' },
      { kind: 'arc', center: 'pivot', radius: 85, from: 'eq', to: 'bob', color: '#f59e0b', label: '\\theta' },
      { kind: 'circle', at: 'bob', r: 30, color: '#0891b2', fill: 'tint', label: 'm' },
      { kind: 'arrow', from: 'bob', to: 'pivot', length: 160, color: '#2f6bff', label: 'T' },
      { kind: 'arrow', from: 'bob', dx: 0, dy: 165, color: '#d71921', label: 'mg' },
      { kind: 'arrow', from: 'bob', dirFrom: 'pivot', length: 140, dashed: true, color: '#16a34a', label: '$mg \\cos\\theta$' },
      { kind: 'arrow', from: 'bob', dx: -110, dy: 55, color: '#7c3aed', label: 'mg \\sin\\theta' },
    ],
  });
  assert.ok(pendulumRes.svg!.includes('mg sin θ'));
  assert.ok(pendulumRes.svg!.includes('mg cos θ'));
  assert.ok(pendulumRes.svg!.includes('>θ<'));
  // Verify Tension arrow was offset laterally so it does NOT sit on top of the rod coordinates (545,355 -> 400,75)
  assert.ok(pendulumRes.svg!.includes('cx="545.0" cy="355.0"'), 'Bob must anchor exactly at rod endpoint');

  // Also test outlier re-anchoring when an AI detaches the bob far away from the rod
  const detachedBobRes = validateAndCompileDiagram({
    width: 800,
    height: 600,
    points: {
      pivot: [400, 80],
      rodEnd: [540, 355],
      badBob: [120, 500],
    },
    elements: [
      { kind: 'line', from: 'pivot', to: 'rodEnd', color: 'ink', strokeWidth: 4 },
      { kind: 'circle', at: 'badBob', r: 28, color: '#0891b2', label: 'm' },
    ],
  });
  assert.equal(detachedBobRes.valid, true);
  assert.equal(detachedBobRes.reanchoredCount, 1, 'Detached bob outlier must be re-anchored to rod endpoint');
  assert.ok(detachedBobRes.svg!.includes('cx="540.0" cy="355.0"'), 'Re-anchored bob must snap to rodEnd');

  // ── 2. Block on an inclined plane ──
  assertDiagramClean('2. Inclined Plane', {
    width: 800,
    height: 600,
    title: 'Block on Inclined Plane',
    points: {
      A: [100, 490],
      B: [700, 490],
      C: [700, 210],
      block: [425, 315],
    },
    elements: [
      { kind: 'polygon', points: ['A', 'B', 'C'], color: 'ink', fill: 'tint' },
      { kind: 'arc', center: 'A', radius: 95, from: 'B', to: 'C', color: '#f59e0b', label: 'θ' },
      { kind: 'rect', at: 'block', w: 110, h: 70, angle: -25, color: '#0891b2', fill: 'card', label: 'm' },
      { kind: 'arrow', from: 'block', dx: -62, dy: -135, color: '#2f6bff', label: 'N' },
      { kind: 'arrow', from: 'block', dx: 0, dy: 165, color: '#d71921', label: 'mg' },
      { kind: 'arrow', from: 'block', dx: 120, dy: -56, color: '#16a34a', label: 'f' },
    ],
  });

  // ── 3. Series / parallel circuit ──
  assertDiagramClean('3. Series-Parallel Circuit', {
    width: 800,
    height: 600,
    title: 'Series-Parallel Circuit',
    points: {
      bl: [110, 470],
      tl: [110, 130],
      r1L: [180, 130],
      r1R: [340, 130],
      jTop: [430, 130],
      jBot: [430, 470],
      b1Top: [430, 200],
      b1Bot: [430, 400],
      b2TR: [650, 130],
      b2Top: [650, 200],
      b2Bot: [650, 400],
      b2BR: [650, 470],
    },
    elements: [
      { kind: 'battery', from: 'tl', to: 'bl', color: '#d71921', label: '12 V' },
      { kind: 'line', from: 'tl', to: 'r1L', color: 'ink' },
      { kind: 'resistor', from: 'r1L', to: 'r1R', color: '#2f6bff', label: 'R_1 = 4 \\Omega' },
      { kind: 'line', from: 'r1R', to: 'jTop', color: 'ink' },
      { kind: 'line', from: 'jTop', to: 'b2TR', color: 'ink' },
      { kind: 'line', from: 'jTop', to: 'b1Top', color: 'ink' },
      { kind: 'resistor', from: 'b1Top', to: 'b1Bot', color: '#16a34a', label: 'R_2 = 6 \\Omega' },
      { kind: 'line', from: 'b1Bot', to: 'jBot', color: 'ink' },
      { kind: 'line', from: 'b2TR', to: 'b2Top', color: 'ink' },
      { kind: 'resistor', from: 'b2Top', to: 'b2Bot', color: '#7c3aed', label: 'R_3 = 3 \\Omega' },
      { kind: 'line', from: 'b2Bot', to: 'b2BR', color: 'ink' },
      { kind: 'line', from: 'b2BR', to: 'bl', color: 'ink' },
      { kind: 'dot', at: 'jTop', r: 7, color: 'ink' },
      { kind: 'dot', at: 'jBot', r: 7, color: 'ink' },
      { kind: 'arrow', from: [210, 90], dx: 95, dy: 0, color: '#d71921', label: 'I' },
    ],
  });

  // ── 4. Ray diagram with a convex lens ──
  assertDiagramClean('4. Lens Ray Diagram', {
    width: 800,
    height: 600,
    title: 'Convex Lens Ray Diagram',
    points: {
      axL: [60, 300],
      axR: [740, 300],
      O: [400, 300],
      F1: [275, 300],
      F2: [525, 300],
      twoF1: [150, 300],
      objBase: [185, 300],
      objTip: [185, 165],
      lensTop: [400, 165],
      imgBase: [660, 300],
      imgTip: [660, 445],
    },
    elements: [
      { kind: 'line', from: 'axL', to: 'axR', dashed: true, color: 'muted', layer: 'background' },
      { kind: 'lens', at: 'O', w: 42, h: 320, color: '#0891b2', label: 'Convex Lens' },
      { kind: 'dot', at: 'F1', r: 6, color: '#0891b2', label: 'F' },
      { kind: 'dot', at: 'F2', r: 6, color: '#0891b2', label: 'F′' },
      { kind: 'dot', at: 'twoF1', r: 6, color: 'muted', label: '2F' },
      { kind: 'arrow', from: 'objBase', to: 'objTip', color: '#2f6bff', strokeWidth: 4, label: 'Object' },
      { kind: 'arrow', from: 'imgBase', to: 'imgTip', color: '#d71921', strokeWidth: 4, label: 'Image' },
      { kind: 'polyline', points: ['objTip', 'lensTop', 'F2', 'imgTip'], color: '#f59e0b', arrowEnd: true },
      { kind: 'polyline', points: ['objTip', 'O', 'imgTip'], color: '#16a34a', arrowEnd: true },
    ],
  });

  // ── 5. Plant cell with labels ──
  assertDiagramClean('5. Plant Cell', {
    width: 800,
    height: 600,
    title: 'Plant Cell Structure',
    points: {
      cell: [400, 300],
      nucleus: [345, 225],
      vacuole: [445, 330],
      chloro: [320, 385],
      mito: [480, 210],
      wallPt: [235, 185],
    },
    elements: [
      { kind: 'rect', at: 'cell', w: 350, h: 360, rx: 46, color: '#16a34a', fill: 'tint', strokeWidth: 5, layer: 'structure' },
      { kind: 'rect', at: 'cell', w: 326, h: 336, rx: 38, color: '#0891b2', fill: 'card', strokeWidth: 2.5, layer: 'structure' },
      { kind: 'circle', at: 'nucleus', r: 44, color: '#7c3aed', fill: 'tint' },
      { kind: 'ellipse', at: 'vacuole', rx: 66, ry: 72, color: '#2f6bff', fill: 'tint' },
      { kind: 'ellipse', at: 'chloro', rx: 34, ry: 18, angle: -20, color: '#16a34a', fill: 'tint' },
      { kind: 'ellipse', at: 'mito', rx: 30, ry: 16, angle: 25, color: '#d71921', fill: 'tint' },
      { kind: 'callout', target: 'wallPt', at: [105, 145], color: '#16a34a', label: 'Cell Wall' },
      { kind: 'callout', target: 'nucleus', at: [105, 255], color: '#7c3aed', label: 'Nucleus' },
      { kind: 'callout', target: 'chloro', at: [115, 430], color: '#16a34a', label: 'Chloroplast' },
      { kind: 'callout', target: 'mito', at: [685, 195], color: '#d71921', label: 'Mitochondria' },
      { kind: 'callout', target: 'vacuole', at: [685, 365], color: '#2f6bff', label: 'Vacuole' },
    ],
  });

  // ── 6. Reaction energy diagram (exothermic) ──
  assertDiagramClean('6. Reaction Energy Diagram', {
    width: 800,
    height: 600,
    title: 'Exothermic Reaction Profile',
    points: {
      origin: [110, 500],
      yTop: [110, 80],
      xEnd: [730, 500],
      rStart: [130, 290],
      rEnd: [250, 290],
      peak: [410, 125],
      pStart: [560, 420],
      pEnd: [690, 420],
      eaBase: [410, 290],
      dhTop: [520, 290],
      dhBot: [520, 420],
    },
    elements: [
      { kind: 'arrow', from: 'origin', to: 'yTop', color: 'ink', layer: 'axes', label: 'Energy' },
      { kind: 'arrow', from: 'origin', to: 'xEnd', color: 'ink', layer: 'axes', label: 'Progress' },
      { kind: 'line', from: 'rEnd', to: 'dhTop', dashed: true, color: 'muted', layer: 'background' },
      { kind: 'curve', points: ['rStart', 'rEnd', 'peak', 'pStart', 'pEnd'], color: '#2f6bff', strokeWidth: 4 },
      { kind: 'arrow', from: 'eaBase', to: 'peak', doubleHeaded: true, color: '#d71921', label: 'E_a' },
      { kind: 'arrow', from: 'dhTop', to: 'dhBot', color: '#16a34a', label: '\\Delta H < 0' },
      { kind: 'label', at: 'rStart', dx: 55, dy: -32, color: 'ink', text: 'Reactants' },
      { kind: 'label', at: 'pEnd', dx: -55, dy: 34, color: 'ink', text: 'Products' },
    ],
  });

  // ── 7. Graph of y = x² with axes and plotted points ──
  const graphRes = assertDiagramClean('7. Graph y = x²', {
    width: 800,
    height: 600,
    title: 'Parabola y = x²',
    points: {
      xMin: [110, 470],
      xMax: [690, 470],
      yMin: [400, 525],
      yMax: [400, 70],
      P_n2: [200, 150],
      P_n1: [300, 390],
      P_0: [400, 470],
      P_1: [500, 390],
      P_2: [600, 150],
    },
    elements: [
      { kind: 'arrow', from: 'xMin', to: 'xMax', color: 'ink', layer: 'axes', label: 'x' },
      { kind: 'arrow', from: 'yMin', to: 'yMax', color: 'ink', layer: 'axes', label: 'y' },
      { kind: 'curve', points: ['P_n2', 'P_n1', 'P_0', 'P_1', 'P_2'], color: '#d71921', strokeWidth: 4, label: 'y = x^2' },
      { kind: 'dot', at: 'P_n2', r: 8, color: '#2f6bff', label: '(-2, 4)' },
      { kind: 'dot', at: 'P_0', r: 8, color: '#2f6bff', label: '(0, 0)' },
      { kind: 'dot', at: 'P_2', r: 8, color: '#2f6bff', label: '(2, 4)' },
    ],
  });
  assert.ok(graphRes.svg!.includes('y = x²'));

  // ── 8. Flowchart with 5 boxes ──
  assertDiagramClean('8. 5-Box Flowchart', {
    width: 800,
    height: 600,
    title: '5-Step Scientific Method Flowchart',
    points: {
      b1: [165, 115],
      b2: [435, 115],
      b3: [640, 295],
      b4: [400, 465],
      b5: [155, 465],
    },
    elements: [
      { kind: 'rect', at: 'b1', w: 190, h: 78, rx: 16, color: '#2f6bff', fill: 'card', label: '1. Observe' },
      { kind: 'rect', at: 'b2', w: 205, h: 78, rx: 16, color: '#0891b2', fill: 'card', label: '2. Hypothesis' },
      { kind: 'rect', at: 'b3', w: 195, h: 78, rx: 16, color: '#f59e0b', fill: 'card', label: '3. Experiment' },
      { kind: 'rect', at: 'b4', w: 190, h: 78, rx: 16, color: '#7c3aed', fill: 'card', label: '4. Analyze' },
      { kind: 'rect', at: 'b5', w: 195, h: 78, rx: 16, color: '#16a34a', fill: 'card', label: '5. Conclude' },
      { kind: 'arrow', from: 'b1', to: 'b2', color: 'ink' },
      { kind: 'arrow', from: 'b2', to: 'b3', color: 'ink' },
      { kind: 'arrow', from: 'b3', to: 'b4', color: 'ink' },
      { kind: 'arrow', from: 'b4', to: 'b5', color: 'ink' },
    ],
  });

  // ── Validation Safety Net: severely broken payload triggers clean fallback instead of broken SVG ──
  const brokenReply = validateStructuredAiReply(
    JSON.stringify({
      type: 'visual',
      subject: 'Physics',
      title: 'Broken Diagram',
      diagram: {
        width: 800,
        height: 600,
        points: { a: [-9999, 5000], b: [9999, -5000] },
        elements: [{ kind: 'line', from: 'a', to: 'b' }],
      },
      steps: ['Step 1: Force equals mass times acceleration.'],
      answer: '$F = ma$',
      spoken: 'Force equals mass times acceleration.',
    }),
    { mentorId: 5, latestUserText: 'Draw F=ma' }
  );
  assert.equal(brokenReply.valid, false);
  assert.equal(brokenReply.svgFailed, true);
  assert.ok(brokenReply.payload?.diagramFallbackNote?.includes('Regenerate diagram'));
});



