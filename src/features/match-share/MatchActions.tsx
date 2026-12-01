import { useState, type ReactNode } from 'react';
import { Link, useHref } from 'react-router-dom';
import './MatchActions.css';

export function ScheduleLink() {
  return <Link to="/#matches">返回赛程</Link>;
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
