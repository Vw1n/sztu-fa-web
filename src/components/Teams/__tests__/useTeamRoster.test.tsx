import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTeamRoster } from '../hooks/useTeamRoster';
import { fetchSeasons, fetchTeamPlayersBySeason } from '../../../api';
import type { Team } from '../../../types';

vi.mock('../../../api', () => ({ fetchSeasons: vi.fn(), fetchTeamPlayersBySeason: vi.fn() }));
const team = { id: 'team-1', teamName: '26新材能新生', gender: 'MALE', groupTeams: [] } as unknown as Team;
describe('球队详情默认赛季', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(fetchSeasons).mockResolvedValue([
      { id: 'principal', name: '2026校长杯男子组', status: 'archived' },
      { id: 'freshmen', name: '2026新生杯男子组', status: 'archived' },
      { id: 'women', name: '2026校长杯女子组', status: 'active' },
    ]);
    vi.mocked(fetchTeamPlayersBySeason).mockResolvedValue([]);
  });
  it('全部赛季归档后仍继承列表已选新生杯，不切回校长杯', async () => {
    const { result } = renderHook(() => useTeamRoster(team, 'freshmen'));
    await waitFor(() => expect(result.current.selectedSeasonId).toBe('freshmen'));
    expect(fetchTeamPlayersBySeason).toHaveBeenCalledWith('team-1', 'freshmen');
    expect(fetchTeamPlayersBySeason).not.toHaveBeenCalledWith('team-1', 'principal');
    act(() => result.current.setSelectedSeasonId('principal'));
    await waitFor(() => expect(fetchTeamPlayersBySeason).toHaveBeenCalledWith('team-1', 'principal'));
  });
  it('列表为全部赛季或性别不兼容时保留可用默认赛季', async () => {
    const { result } = renderHook(() => useTeamRoster(team, 'women'));
    await waitFor(() => expect(result.current.selectedSeasonId).toBe('principal'));
    expect(fetchTeamPlayersBySeason).not.toHaveBeenCalledWith('team-1', 'women');
  });
});
