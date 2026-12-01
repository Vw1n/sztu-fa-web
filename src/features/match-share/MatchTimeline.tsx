import type { ReactNode } from 'react';
import { getPenaltyScore, isShootoutEvent } from '../../components/Matches/utils/matchOutcome';
import type { Match, MatchEvent } from '../../types';
import { TeamBadge } from './TeamBadge';

const assistIcon = '👟';

function PenaltyKickIcon({ missed = false }: { missed?: boolean }) {
  return (
    <span className="penalty-kick-icon" aria-hidden="true">
      <span>⚽</span>
      {missed && <span className="penalty-miss-cross">×</span>}
    </span>
  );
}

const eventPresentation = new Map<string, { label: string; icon: ReactNode }>([
  ['goal', { label: '进球', icon: '⚽' }],
  ['own_goal', { label: '乌龙球', icon: '🥅' }],
  ['penalty', { label: '点球', icon: '🎯' }],
  ['penalty_miss', { label: '点球罚失', icon: <PenaltyKickIcon missed /> }],
  ['yellow_card', { label: '黄牌', icon: '🟨' }],
  ['red_card', { label: '红牌', icon: '🟥' }],
  ['yellow_to_red', { label: '两黄变一红', icon: '🟨🟥' }],
  ['substitution', { label: '换人', icon: '🔄' }],
]);

const eventLegend = [
  { icon: '⚽', label: '进球' },
  { icon: '🎯', label: '点球' },
  { icon: <PenaltyKickIcon missed />, label: '点球未进' },
  { icon: '🥅', label: '乌龙球' },
  { icon: assistIcon, label: '助攻' },
];

const unknownMinute = Number.MAX_SAFE_INTEGER;

function eventClock(value: MatchEvent['eventTime']) {
  const text = String(value ?? '').trim();
  const parts = /^(\d+)\s*(?:\+\s*(\d+))?\s*(?:['′’]|分钟)?$/u.exec(text);
  if (parts) {
    const [, minute, added] = parts;
    return {
      minute: Number(minute),
      added: Number(added ?? 0),
      label: text,
    };
  }
  if (/^(HT|中场|中场休息)$/i.test(text)) {
    // 官网按 40 分钟半场排列中场标记。
    return { minute: 40.5, added: 0, label: text };
  }
  return { minute: unknownMinute, added: 0, label: text || '—' };
}

function playerText(name?: string | null, number?: string | number | null) {
  const playerName = name?.trim() || '未知球员';
  const jersey = String(number ?? '').trim();
  return jersey ? `${playerName}（${jersey} 号）` : playerName;
}

function EventPlayer({ name, number }: { name?: string | null; number?: string | number }) {
  return (
    <strong className="event-player">
      {name?.trim() || '未知球员'}
      {number !== undefined && ` (${String(number).trim()}号)`}
    </strong>
  );
}

function EventDescription({ event, action }: { event: MatchEvent; action: string }) {
  const player = <EventPlayer name={event.playerName} number={event.jerseyNumber ?? ''} />;
  if (event.eventType === 'substitution') {
    return <>换上 {player}，换下 <EventPlayer name={event.subPlayerName} number={event.subJerseyNumber ?? ''} /></>;
  }

  const assist = ['goal', 'penalty'].includes(event.eventType) && event.assistPlayerName?.trim();
  return <>
    {event.playerName?.trim() && <>{player} </>}
    {action}
    {assist && <span className="event-assist">(助攻: <EventPlayer name={assist} />)</span>}
  </>;
}

interface TimelineEntry {
  event: MatchEvent;
  label: string;
}

function EventList({ match, entries }: { match: Match; entries: TimelineEntry[] }) {
  return (
    <ol className="event-list regular-events" aria-label="比赛过程" role="list">
      <li className="timeline-start">
        <span>比赛开始</span>
        <span className="timeline-clock" aria-hidden="true">🕐</span>
        <span className="timeline-start-dot" aria-hidden="true" />
      </li>
      {entries.map(({ event, label: timeLabel }) => {
        const team = event.teamType === 'home' ? match.homeTeam : match.awayTeam;
        const presentation = eventPresentation.get(event.eventType);
        const action = presentation?.label ?? (event.description?.trim() || '事件');
        return (
          <li className="event-row" key={event.id} data-side={event.teamType} data-type={event.eventType}>
            <div className="event-marker">
              <span className="event-time">{timeLabel}</span>
              <span className="event-icon" aria-hidden="true">{presentation?.icon ?? '📢'}</span>
            </div>
            <div className="event-detail">
              <div className="event-team-header">
                <TeamBadge team={team} className="event-team-badge" />
                <span className="event-team">{team.teamName}</span>
              </div>
              <p className="event-description"><EventDescription event={event} action={action} /></p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function shootoutSortKey({ shootoutOrder }: MatchEvent) {
  return shootoutOrder && shootoutOrder > 0 ? shootoutOrder : unknownMinute;
}

function ShootoutTimeline({ match, kicks }: { match: Match; kicks: MatchEvent[] }) {
  const finalScore = getPenaltyScore(match);
  const runningScore = { home: 0, away: 0 };
  const rows = kicks.map(event => {
    const scored = event.eventType === 'penalty_shootout_goal';
    if (scored) runningScore[event.teamType] += 1;
    return { event, scored, score: `${runningScore.home}-${runningScore.away}` };
  });

  return (
    <section className="event-shootout" aria-labelledby="shootout-heading">
      <h3 id="shootout-heading">点球大战 {finalScore && <strong>{finalScore.home}-{finalScore.away}</strong>}</h3>
      <ol className="event-list shootout-list" aria-label="点球大战" role="list">
        {rows.map(({ event, scored, score }) => {
          const team = event.teamType === 'home' ? match.homeTeam : match.awayTeam;
          return (
            <li className="event-row" key={event.id} data-side={event.teamType}>
              <div className="event-marker" aria-hidden="true"><span className="shootout-dot">点</span></div>
              <div className="event-detail shootout-kick">
                <div className="shootout-kick-content">
                  <span className="shootout-outcome">
                    <PenaltyKickIcon missed={!scored} />
                    <span className="visually-hidden">{scored ? '罚中' : '罚失'}</span>
                  </span>
                  <span className="shootout-player">{playerText(event.playerName, event.jerseyNumber)}</span>
                  <span className="shootout-score"><span className="visually-hidden">累计比分 </span>({score})</span>
                </div>
                <span className="event-team shootout-team">{team.teamName}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function MatchTimeline({ match }: { match: Match }) {
  const events = match.events ?? [];
  const regular = events
    .filter(event => !isShootoutEvent(event))
    .map(event => ({ event, ...eventClock(event.eventTime) }))
    .sort((left, right) => left.minute - right.minute || left.added - right.added);
  const shootout = events
    .filter(isShootoutEvent)
    .sort((left, right) => shootoutSortKey(left) - shootoutSortKey(right));

  return (
    <section className="match-timeline" aria-labelledby="timeline-heading">
      <h2 id="timeline-heading"><span aria-hidden="true">📝 </span>比赛关键事件回顾</h2>
      {events.length === 0 && <p className="timeline-empty">暂无比赛事件</p>}
      {regular.length > 0 && <EventList match={match} entries={regular} />}
      {shootout.length > 0 && <ShootoutTimeline match={match} kicks={shootout} />}
      {events.length > 0 && match.status === 'completed' && (
        <p className="timeline-end"><span aria-hidden="true">🏁</span>比赛结束</p>
      )}
      {events.length > 0 && (
        <ul className="event-legend" aria-label="比赛事件图例" role="list">
          {eventLegend.map(item => (
            <li key={item.label}><span aria-hidden="true">{item.icon}</span> {item.label}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
