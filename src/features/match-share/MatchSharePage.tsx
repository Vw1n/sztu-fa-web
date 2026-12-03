import { useEffect, useState, type KeyboardEvent } from 'react';
import { useParams } from 'react-router-dom';
import { MatchActions, ScheduleLink } from './MatchActions';
import { fetchMatchById, MatchNotFoundError } from '../../api/matches';
import type { Match } from '../../types';
import { MatchLineups } from './MatchLineups';
import { MatchTimeline } from './MatchTimeline';
import { Scoreboard } from './Scoreboard';
import './MatchSharePage.css';

type View = { kind: 'ready'; match: Match } | { kind: 'loading' | 'missing' | 'error' | 'timeout' };

const matchRequestTimeoutMs = 15_000;

const matchTabs = [
  { id: 'events', name: '关键事件', icon: '📝' },
  { id: 'lineups', name: '双方阵容', icon: '🏃' },
] as const;
type MatchTab = typeof matchTabs[number]['id'];

function MatchDetails({ match, matchId }: { match: Match; matchId: string }) {
  const [activeTab, setActiveTab] = useState<MatchTab>('events');

  function handleTabKey(event: KeyboardEvent<HTMLDivElement>) {
    let nextTab: MatchTab;
    switch (event.key) {
      case 'Home': nextTab = 'events'; break;
      case 'End': nextTab = 'lineups'; break;
      case 'ArrowLeft':
      case 'ArrowRight': nextTab = activeTab === 'events' ? 'lineups' : 'events'; break;
      default: return;
    }
    event.preventDefault();
    setActiveTab(nextTab);
    event.currentTarget.querySelector<HTMLButtonElement>(`#tab-${nextTab}`)?.focus();
  }

  return <>
    <Scoreboard match={match} />
    <MatchActions matchId={matchId}>
      <ScheduleLink matchId={matchId} seasonId={match.seasonId} />
    </MatchActions>
    <div className="match-tabs" role="tablist" aria-label="比赛内容" onKeyDown={handleTabKey}>
      {matchTabs.map(tab => (
        <button
          key={tab.id}
          id={`tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          aria-controls={`panel-${tab.id}`}
          tabIndex={activeTab === tab.id ? 0 : -1}
          onClick={() => setActiveTab(tab.id)}
        >
          <span aria-hidden="true">{tab.icon}</span> {tab.name}
        </button>
      ))}
    </div>
    <div id="panel-events" className="match-panel" role="tabpanel" aria-labelledby="tab-events" tabIndex={0} hidden={activeTab !== 'events'}>
      <MatchTimeline match={match} />
    </div>
    <div id="panel-lineups" className="match-panel" role="tabpanel" aria-labelledby="tab-lineups" tabIndex={0} hidden={activeTab !== 'lineups'}>
      <MatchLineups match={match} />
    </div>
  </>;
}

function MatchPage({ matchId }: { matchId: string }) {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setView({ kind: 'loading' });
    const timeout = window.setTimeout(() => {
      controller.abort();
      setView({ kind: 'timeout' });
    }, matchRequestTimeoutMs);
    fetchMatchById(matchId, controller.signal).then(match => {
      if (controller.signal.aborted) return;
      if (!match?.homeTeam?.teamName || !match.awayTeam?.teamName) {
        setView({ kind: 'error' });
        return;
      }
      setView({ kind: 'ready', match });
      document.title = `${match.homeTeam.teamName} vs ${match.awayTeam.teamName} · SZTUFA`;
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setView({ kind: error instanceof MatchNotFoundError ? 'missing' : 'error' });
    }).finally(() => {
      window.clearTimeout(timeout);
    });
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [matchId, attempt]);

  if (view.kind === 'ready') return <MatchDetails match={view.match} matchId={matchId} />;
  return <>
    <h1 className="match-heading">比赛详情</h1>
    {(view.kind === 'error' || view.kind === 'timeout') && <div className="message" role="alert">
      {view.kind === 'timeout' ? '比赛加载超时，请重试。' : '比赛加载失败。'}
      <button type="button" onClick={() => setAttempt(value => value + 1)}>重试</button>
    </div>}
    {view.kind === 'missing' && <div className="message">比赛不存在。<ScheduleLink /></div>}
    {view.kind === 'loading' && <div className="message" role="status">正在加载比赛…</div>}
  </>;
}

export default function MatchSharePage() {
  const { matchId } = useParams<'matchId'>();

  useEffect(() => {
    const previousTitle = document.title;
    document.title = '比赛详情 · SZTUFA';
    return () => { document.title = previousTitle; };
  }, [matchId]);

  return (
    <div className="match-share">
      <header className="masthead">
        <div className="masthead-inner">
          <b>SZTUFA</b><span>深圳技术大学足球协会</span>
        </div>
      </header>
      <main className="match-page">
        {matchId && <MatchPage key={matchId} matchId={matchId} />}
      </main>
    </div>
  );
}
