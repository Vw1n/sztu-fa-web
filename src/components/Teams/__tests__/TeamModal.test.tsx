import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TeamModal from '../TeamModal';
import type { Team } from '../../../types';
import { MatchCard } from '../../Matches/components/MatchCard';

const team: Team = {
  id: 'test', teamName: '26新材能新生', teamLogo: '', homeJersey: '', awayJersey: '',
  teamDoctor: '', headCoach: '', teamLeader: '', coachPhone: '', leaderPhone: '',
  homeJerseyColor: '', awayJerseyColor: '', createdAt: '', updatedAt: '',
};
const props = { team, seasons: [], selectedSeasonId: '', displayPlayers: [], playersLoading: false, rosterError: null, onClose: vi.fn(), onSeasonChange: vi.fn(), onPreviewImage: vi.fn() };

describe('TeamModal', () => {
  it('omits both jerseys when no photos were uploaded', () => {
    render(<TeamModal {...props} />);
    expect(screen.queryByAltText('主场球衣')).toBeNull();
    expect(screen.queryByAltText('客场球衣')).toBeNull();
    expect(document.querySelector('.modalJerseys')).toBeNull();
  });
  it('shows and previews only the jersey that has been uploaded', () => {
    render(<TeamModal {...props} team={{ ...team, homeJersey: '/jersey.webp' }} />);
    fireEvent.click(screen.getByAltText('主场球衣'));
    expect(props.onPreviewImage).toHaveBeenCalledWith('/jersey.webp');
    expect(screen.queryByAltText('客场球衣')).toBeNull();
  });
  it('supports Escape and labels the close control', () => {
    const close = vi.fn();
    render(<TeamModal {...props} onClose={close} />);
    expect(screen.getByRole('button', { name: '关闭球队详情' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(close).toHaveBeenCalledOnce();
  });
  it('retries an expired jersey then removes the empty jersey section', () => {
    render(<TeamModal {...props} team={{ ...team, homeJersey: '/expired.webp' }} />);
    fireEvent.error(screen.getByAltText('主场球衣'));
    expect(screen.getByAltText('主场球衣')).toHaveAttribute('src', expect.stringContaining('image_retry='));
    fireEvent.error(screen.getByAltText('主场球衣'));
    expect(screen.queryByAltText('主场球衣')).toBeNull();
    expect(document.querySelector('.modalJerseys')).toBeNull();
  });
  it('preserves the other jersey when one fails and loads a replacement URL', () => {
    const view = render(<TeamModal {...props} team={{ ...team, homeJersey: '/expired.webp', awayJersey: '/valid.webp' }} />);
    fireEvent.error(screen.getByAltText('主场球衣'));
    fireEvent.error(screen.getByAltText('主场球衣'));
    expect(screen.getByAltText('客场球衣')).toHaveAttribute('src', '/valid.webp');
    view.rerender(<TeamModal {...props} team={{ ...team, homeJersey: '/replacement.webp', awayJersey: '/valid.webp' }} />);
    expect(screen.getByAltText('主场球衣')).toHaveAttribute('src', '/replacement.webp');
  });
});

it('retains the score and penalty result when match logos use the fallback', () => {
  render(<MatchCard match={{
    id: 'match', homeTeamId: team.id, awayTeamId: 'away', homeTeam: team,
    awayTeam: { ...team, id: 'away', teamName: '26中德新生' },
    homeScore: 0, awayScore: 0, homePenaltyScore: 4, awayPenaltyScore: 3,
    status: 'completed', decidedBy: 'PENALTIES', knockoutRound: 'F',
    matchDate: '2026-11-14T15:00:00Z', location: '北区', createdAt: '', updatedAt: '',
  }} onMatchClick={vi.fn()} onPlayerClick={vi.fn()} />);
  expect(screen.getByText('点球 4-3')).toBeInTheDocument();
  expect(screen.getAllByText('0')).toHaveLength(2);
  expect(screen.getByText(/决赛/)).toBeInTheDocument();
});
