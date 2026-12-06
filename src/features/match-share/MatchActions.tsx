import { useState, type ReactNode } from 'react';
import { Link, useHref } from 'react-router-dom';
import './MatchActions.css';

export function ScheduleLink({ matchId, seasonId }: { matchId?: string; seasonId?: string | null }) {
  const params = new URLSearchParams();
  if (matchId) params.set('matchId', matchId);
  if (matchId && seasonId) params.set('seasonId', seasonId);
  const search = params.toString();
  return <Link to={{ pathname: '/', search: search ? `?${search}` : '', hash: '#matches' }}>返回赛程</Link>;
}

export function MatchActions({ matchId, children }: { matchId: string; children?: ReactNode }) {
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'manual'>('idle');
  const path = useHref(`/matches/${encodeURIComponent(matchId)}`);
  const url = new URL(path, window.location.origin).href;

  async function copyLink() {
    if (status === 'copying') return;
    setStatus('copying');
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }

  return (
    <div className="match-actions">
      <div className="match-action-row">
        <span role="status">
          {status === 'copied' && '已复制比赛链接'}
          {status === 'manual' && '无法自动复制，请手动复制下方链接。'}
        </span>
        <button type="button" onClick={copyLink} aria-disabled={status === 'copying'}>
          复制比赛链接
        </button>
        {children}
      </div>
      {status === 'manual' && (
        <input
          aria-label="比赛链接"
          value={url}
          readOnly
          onFocus={event => event.currentTarget.select()}
        />
      )}
    </div>
  );
}
