import { BarChart3, Calendar, ChevronRight, Clock, FileSpreadsheet } from 'lucide-react';
import { GrandLineAdminRowControls } from '@/components/admin/GrandLineScheduleSheet';
import { MockRegistrationEditor } from '@/components/grand-line/MockRegistration';
import type { AmbassadorCustomTest } from '@/services/ambassadorTestService';

interface Props {
  nextMock: AmbassadorCustomTest | null;
  draft: AmbassadorCustomTest | null;
  completed: AmbassadorCustomTest | null;
  nowMs: number;
  onCreate: () => void;
  onUpdated: (updated: AmbassadorCustomTest) => void;
  onReview: (testId: string) => void;
}

const actionClass = 'ncd-btn ncd-glass min-h-[44px] px-3.5 text-xs font-bold';
const mutedStyle = { color: 'var(--cw-muted)' };

export function ExaminerWorkspaceOverview({ nextMock, draft, completed, nowMs, onCreate, onUpdated, onReview }: Props) {
  return (
    <>
      <section
        aria-label="Next up"
        className="ncd-card min-w-0 space-y-3"
        data-examiner-next-mock={nextMock ? true : undefined}
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="ncd-font-doto text-lg font-bold">Next up</h2>
          <span className="ncd-chip-red w-fit"><Calendar size={12} aria-hidden="true" />Next mock</span>
        </div>
        {nextMock?.startAt ? (
          <>
            <div className="space-y-1">
              <h3 className="break-words text-lg font-bold leading-tight sm:text-xl">{nextMock.title}</h3>
              <p className="text-sm" style={mutedStyle}>
                {nextMock.subject} · {nextMock.questionCount} {nextMock.questionCount === 1 ? 'question' : 'questions'}
              </p>
            </div>
            <MockRegistrationEditor
              key={nextMock.id}
              testId={nextMock.id}
              featured={{ title: nextMock.title, nowMs, scheduledStartAt: nextMock.startAt }}
            />
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold">No upcoming public mock</h3>
              <p className="text-sm" style={mutedStyle}>Publish and schedule a mock to set its registration window here.</p>
            </div>
            <button type="button" className={actionClass} onClick={onCreate}>
              Create a mock <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      <section aria-label="Needs attention" className="ncd-card min-w-0 space-y-3">
        <h2 className="ncd-font-doto text-lg font-bold">Needs attention</h2>
        {draft || completed ? (
          <ul className="grid min-w-0 gap-2 lg:grid-cols-2">
            {draft && (
              <li className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl border p-3" style={{ borderColor: 'var(--cw-line)', background: 'var(--cw-card2)' }}>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-xs font-semibold" style={mutedStyle}><Clock size={15} aria-hidden="true" /> Draft needs a start time</p>
                  <p className="mt-1 break-words font-bold">{draft.title}</p>
                </div>
                <GrandLineAdminRowControls
                  test={draft}
                  nowMs={nowMs}
                  allowOwner
                  onUpdated={onUpdated}
                  render={({ openSchedule, canManageTests }) => (
                    <button type="button" className={actionClass} onClick={openSchedule} disabled={!canManageTests}>
                      <Calendar size={15} aria-hidden="true" /> Schedule draft
                    </button>
                  )}
                />
              </li>
            )}
            {completed && (
              <li className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-2xl border p-3" style={{ borderColor: 'var(--cw-line)', background: 'var(--cw-card2)' }}>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-xs font-semibold" style={mutedStyle}><BarChart3 size={15} aria-hidden="true" /> Completed · {completed.attemptsCount} {completed.attemptsCount === 1 ? 'attempt' : 'attempts'}</p>
                  <p className="mt-1 break-words font-bold">{completed.title}</p>
                </div>
                <button type="button" className={actionClass} onClick={() => onReview(completed.id)}>
                  Review results <ChevronRight size={15} aria-hidden="true" />
                </button>
              </li>
            )}
          </ul>
        ) : (
          <p className="flex items-center gap-2 text-sm" style={mutedStyle}><FileSpreadsheet size={16} aria-hidden="true" /> No drafts to schedule or completed results to review.</p>
        )}
      </section>
    </>
  );
}
