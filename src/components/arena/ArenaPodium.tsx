import { Trophy } from 'lucide-react';
import './arenaLobby.css';

type Place = { rank: number; name: string; result: string };

export function ArenaPodium({ entries }: { entries: Place[] }) {
  const leaders = entries.filter(({ rank }) => rank >= 1 && rank <= 3);
  if (leaders.length !== 3 || ![1, 2, 3].every(n => leaders.some(p => p.rank === n))) return null;
  return (
    <ol className="arena-podium" aria-label="Top three">
      {leaders.sort((a, b) => a.rank - b.rank).map(({ rank, name, result }) => (
        <li key={rank} data-place={rank}>
          <span><Trophy size={16} aria-hidden="true" /> #{rank}</span>
          <strong dir="auto" title={name}>{name}</strong>
          <b>{result}</b>
        </li>
      ))}
    </ol>
  );
}
