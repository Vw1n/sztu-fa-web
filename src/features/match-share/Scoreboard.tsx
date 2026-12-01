import { getPenaltyScore } from '../../components/Matches/utils/matchOutcome';
import type { Match, Team } from '../../types';
import { TeamBadge } from './TeamBadge';

const statusLabels: Record<string, string> = {
  scheduled: '未开赛', in_progress: '进行中', completed: '已结束',
};
const rounds: Record<string, string> = {
  F: '决赛', SF: '半决赛', QF: '四分之一决赛', R16: '十六强',
  '3RD': '季军赛', '3RD_PLACE': '季军赛', THIRD_PLACE: '季军赛',
};
const kickoffFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  timeZone: 'Asia/Shanghai', hourCycle: 'h23',
});

function TeamSummary({ team, side }: { team: Team; side: string }) {
  return <div className="team">
    <TeamBadge team={team} className="crest" />
    <strong><span className="visually-hidden">{side} </span>{team.teamName}</strong>
  </div>;
}

export function Scoreboard({ match }: { match: Match }) {
  const scheduled = match.status === 'scheduled';
  const penalties = scheduled ? null : getPenaltyScore(match);
  const date = match.matchDate ? new Date(match.matchDate) : null;
  const round = rounds[match.knockoutRound ?? ''];
  return <>
    <header className="match-heading">
      <span className="status" data-status={match.status}>{statusLabels[match.status] ?? '状态待确认'}</span>
      <h1>比赛详情</h1>
      {round && <span className="match-round">{round}</span>}
    </header>
    <article aria-label="比赛比分">
      <div className="sides">
        <TeamSummary team={match.homeTeam} side="主队" />
        <div className="result">
          <div className="score">
            <span>{scheduled ? '–' : match.homeScore ?? '–'}</span>
            <span className="separator">:</span>
            <span>{scheduled ? '–' : match.awayScore ?? '–'}</span>
          </div>
          {penalties && <div className="penalties">点球 {penalties.home} : {penalties.away}</div>}
        </div>
        <TeamSummary team={match.awayTeam} side="客队" />
      </div>
      <dl className="details">
        <div>
          <dt><span className="detail-icon" aria-hidden="true">📍</span>比赛场地</dt>
          <dd>{match.location || '待定'}</dd>
        </div>
        <div>
          <dt><span className="detail-icon" aria-hidden="true">📅</span>开球时间</dt>
          <dd>{date && Number.isFinite(date.valueOf()) ? kickoffFormat.format(date) : '待定'}</dd>
        </div>
      </dl>
    </article>
  </>;
}
