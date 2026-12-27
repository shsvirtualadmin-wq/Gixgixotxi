import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(process.cwd());

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

// 1. Shared DashboardShell fluid layout & Captain route exclusion from desktop right ad rail
const shellSource = readSource('src/components/dashboard/DashboardShell.tsx');
assert.match(
  shellSource,
  /const isCaptainRoute\s*=[\s\S]*?'\/dashboard\/captain'/,
  'DashboardShell must identify /dashboard/captain as a Captain workspace route'
);
assert.match(
  shellSource,
  /const canShowDesktopSidebar\s*=[\s\S]*?!isCaptainRoute/,
  'DashboardShell must exclude Captain routes from the desktop right ad sidebar so the content area is never squeezed'
);
assert.match(
  shellSource,
  /max-w-\[1400px\]/,
  'DashboardShell main content container must use the fluid max-w-[1400px] width'
);

// 2. Captain Dashboard ("My Quizzes") vertical-stack card grid & responsive layout invariants
const captainSource = readSource('src/pages/dashboard/AmbassadorDashboardPage.tsx');
assert.match(
  captainSource,
  /grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4 items-stretch/,
  'Captain My Quizzes must use a 1/2/3-column responsive grid (1 col <1024px, 2 cols >=1024px, 3 cols >=1536px)'
);
assert.match(
  captainSource,
  /data-captain-quiz-card="true"\s+className="ncd-test-row w-full min-w-0 h-full flex flex-col justify-between gap-3\.5"/,
  'Captain quiz cards must be full-width vertical flex-col stacks'
);
assert.match(
  captainSource,
  /title=\{t\.title\}\s+className="w-full min-w-0 text-lg font-bold leading-snug tracking-normal break-words hyphens-none \[word-break:normal\] line-clamp-2"/,
  'Captain quiz titles must sit on their own full-width line with text-lg, normal word wrapping, 2-line clamp, and title tooltip'
);
assert.doesNotMatch(
  captainSource,
  /break-all/,
  'Captain dashboard must never use break-all on quiz titles or cards'
);
assert.match(
  captainSource,
  /hidden md:flex flex-wrap items-center justify-start gap-2 w-full min-w-0/,
  'Captain quiz card desktop/tablet actions must wrap cleanly left-aligned without shrink-0'
);
assert.match(
  captainSource,
  /flex md:hidden flex-wrap items-center justify-between gap-2 w-full min-w-0/,
  'Captain quiz card mobile (<768px) row must show primary actions plus an overflow menu'
);
assert.match(
  captainSource,
  /data-quiz-overflow-root="true"[\s\S]*?aria-haspopup="menu"[\s\S]*?role="menu"[\s\S]*?setDeleteConfirmTest\(t\)/,
  'Captain mobile overflow menu must expose secondary actions and keep Delete behind the confirmation modal'
);

// 3. Shared GrandLineStatusPills & GrandLineAdminRowControls support wrapping & custom render
const scheduleSheetSource = readSource('src/components/admin/GrandLineScheduleSheet.tsx');
assert.match(
  scheduleSheetSource,
  /export interface GrandLineAdminRowActionHandlers/,
  'GrandLineScheduleSheet must export GrandLineAdminRowActionHandlers for responsive action menus'
);
assert.match(
  scheduleSheetSource,
  /whitespace-nowrap/,
  'GrandLineStatusPills and row controls must prevent mid-pill/mid-button line breaks'
);

// 4. Matching cramped card patterns across the app follow the same vertical-stack / flex-1 fixes
const grandLineAdminSource = readSource('src/components/admin/GrandLineTestsAdminSection.tsx');
assert.match(
  grandLineAdminSource,
  /grid grid-cols-1 xl:grid-cols-2 gap-3\.5 items-stretch/,
  'GrandLineTestsAdminSection must use a responsive vertical-stack card grid'
);
assert.match(
  grandLineAdminSource,
  /break-words hyphens-none \[word-break:normal\] line-clamp-2/,
  'GrandLineTestsAdminSection titles must use normal word wrapping and 2-line clamp'
);
assert.doesNotMatch(
  grandLineAdminSource,
  /className="shrink-0 pt-2 lg:pt-0/,
  'GrandLineTestsAdminSection must not wrap action controls in a shrink-0 horizontal sibling'
);

const grandLinePageSource = readSource('src/pages/GrandLinePage.tsx');
assert.match(
  grandLinePageSource,
  /grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 items-stretch/,
  'GrandLinePage test list must use the 1/2/3-column responsive card grid'
);
assert.match(
  grandLinePageSource,
  /max-w-6xl mx-auto mt-8 space-y-4/,
  'GrandLinePage must use the consistent max-w-6xl desktop container'
);
assert.match(
  grandLinePageSource,
  /break-words line-clamp-3/,
  'GrandLinePage test titles must use normal word wrapping on their own full-width line'
);

// 5. Dashboard pages do not re-cap shared fluid width below 1400px
for (const pagePath of [
  'src/pages/dashboard/ArenaDashboardPage.tsx',
  'src/pages/dashboard/PracticePage.tsx',
  'src/pages/dashboard/BookmarksPage.tsx',
]) {
  const src = readSource(pagePath);
  assert.doesNotMatch(
    src,
    /max-w-\[1000px\]|max-w-5xl/,
    `${pagePath} must not impose an inner max-w-[1000px] or max-w-5xl cap inside DashboardShell`
  );
}

// 6. Arena result requests distinguish an empty leaderboard from a failed API request.
const ambassadorServiceSource = readSource('src/services/ambassadorTestService.ts');
const grandLineLeaderboardService = ambassadorServiceSource.slice(
  ambassadorServiceSource.indexOf('export async function getGrandLineLeaderboard'),
  ambassadorServiceSource.indexOf('export type AmbassadorTestDoc')
);
assert.doesNotMatch(
  grandLineLeaderboardService,
  /catch\s*\{\s*return\s*\[\];\s*\}/,
  'Grand Line leaderboard service must propagate API errors instead of presenting outages as zero attempts'
);

const examinerDashboardSource = readSource('src/pages/dashboard/AmbassadorDashboardPage.tsx');
assert.match(examinerDashboardSource, /resultsRequestIdRef/, 'Examiner results must ignore late responses from previously selected tests');
assert.match(examinerDashboardSource, /Could not load student results/, 'Examiner results must distinguish request failures from a genuinely empty test');
assert.match(examinerDashboardSource, /window\.setInterval\(\(\) => \{[\s\S]*?!document\.hidden[\s\S]*?loadResultsForSelected\(selectedResultTestId, true\)[\s\S]*?15_000/, 'Live results refresh automatically without a manual refresh icon');
assert.match(examinerDashboardSource, /onClick=\{\(\) => void loadResultsForSelected\(selectedResultTestId, false\)\}/, 'Failed results still have a retry action');

// 7. Examiner analytics use graded responses only and provide separate CSV exports.
const examinerAnalyticsSource = readSource('src/pages/dashboard/AmbassadorDashboardPage.tsx');
assert.match(examinerAnalyticsSource, /buildExaminerQuestionMetrics/, 'Examiner analytics must aggregate graded question responses');
assert.match(examinerAnalyticsSource, /MOST DIFFICULT QUESTIONS/, 'Examiner analytics must show the lowest-accuracy questions');
assert.match(examinerAnalyticsSource, /exportStudentResults/, 'Examiner analytics must export student results');
assert.match(examinerAnalyticsSource, /exportQuestionAnalysis/, 'Examiner analytics must export question-level analysis');
assert.match(examinerAnalyticsSource, /Question-level data/, 'Examiner analytics must disclose how many submissions include graded question detail');
// 8. Examiner result analytics support searchable, sortable, date-filtered views and trends.
const examinerResultsUxSource = readSource('src/pages/dashboard/AmbassadorDashboardPage.tsx');
assert.match(examinerResultsUxSource, /resultSearch/, 'Examiner results must support student-name search');
assert.match(examinerResultsUxSource, /resultSort/, 'Examiner results must support sorting');
assert.match(examinerResultsUxSource, /resultDateRange/, 'Examiner results must support date-range filtering');
assert.match(examinerResultsUxSource, /SUBMISSION TREND/, 'Examiner analytics must display a date-wise submission trend');
assert.match(examinerResultsUxSource, /getAttemptDateMs/, 'Examiner analytics must normalize supported timestamp formats');
// 9. Examiner analytics normalize local calendar dates and filter the same rows shown in the report.
const examinerAnalyticsUxSource = readSource('src/pages/dashboard/AmbassadorDashboardPage.tsx');
assert.match(examinerAnalyticsUxSource, /function getLocalDateKey/, 'Daily trend buckets must use local calendar dates');
assert.match(examinerAnalyticsUxSource, /filteredTestResults\.map/, 'Student list must render the filtered result set');
assert.match(examinerAnalyticsUxSource, /filteredTestResults\.map\(\(row, index\)/, 'Student CSV must export the filtered result set');
assert.match(examinerAnalyticsUxSource, /No matching submissions/, 'Empty search and date filters must show a useful empty state');
console.log('captainQuizCardLayout tests passed!');
