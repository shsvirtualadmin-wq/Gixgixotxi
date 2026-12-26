import { useId } from 'react';
import { getUniversityPapers, missingPaperSections, resolveUniversityPaper, type PaperBankSubject } from '@/constants/universityTracks';

export function UniversityPaperPicker({ bank, value, onChange, inventory, checking = false }: {
  bank: Parameters<typeof getUniversityPapers>[0];
  value: string;
  onChange: (id: string) => void;
  inventory: readonly PaperBankSubject[];
  checking?: boolean;
}) {
  const id = useId();
  const papers = getUniversityPapers(bank);
  if (!papers.length) return <p className="text-sm text-[var(--text-muted)]">Practice mixed or individual subjects from this university’s own bank. This is not a verified official mock paper.</p>;
  const paper = resolveUniversityPaper(bank, value);
  const missing = paper && !checking ? missingPaperSections(paper, inventory) : [];
  return (
    <div className="grid gap-1.5 text-sm">
      {papers.length > 1 ? (
        <>
          <label className="font-semibold text-[var(--text)]" htmlFor={id}>Entry-test stream</label>
          <select id={id} value={value} onChange={(event) => onChange(event.target.value)}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-[var(--text)]">
            <option value="">Choose your stream or paper</option>
            {papers.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </>
      ) : <p className="font-semibold text-[var(--text)]">{paper?.label}</p>}
      {paper && <>
        <p className="text-[var(--text-muted)]">{paper.note || 'Boardly practice questions, not an official exam paper.'}</p>
        <p className="text-[var(--text-muted)]">{paper.sections.map(({ label }) => label).join(' · ')}</p>
        <a className="w-fit font-medium underline underline-offset-2" href={paper.source} target="_blank" rel="noreferrer">
          {paper.evidence === 'official-subjects' ? 'Official subject criteria' : 'Reference and eligibility'}
        </a>
        {Boolean(missing.length) && <p className="text-[var(--text-muted)]" role="status">
          Not stocked here: {missing.map(({ label }) => label).join(', ')}. Boardly won’t substitute other subjects.
        </p>}
      </>}
    </div>
  );
}
