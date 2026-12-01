import { useState } from 'react';
import type { Team } from '../../types';

export function TeamBadge({ team, className }: { team: Team; className: string }) {
  const [failed, setFailed] = useState(false);
  const initials = Array.from(team.teamName.trim()).slice(0, 2).join('');

  return (
    <span className={className} aria-hidden="true">
      {team.teamLogo && !failed
        ? <img src={team.teamLogo} alt="" onError={() => setFailed(true)} />
        : <span className="crest-fallback">{initials}</span>}
    </span>
  );
}
