import { useEffect, useState } from 'react';
import { fetchMatchById, fetchMatches, fetchSeasons, fetchTeams } from '../../../api';
import type { Match, PaginatedResponse, Season, Team } from '../../../types';
import type { SortOption, StatusFilter } from '../types';
import { selectUpcomingMatches, sortMatches } from '../utils/matchData';

const pageSize = 5;
const initialSearchSize = pageSize * 2;
const pagesPerBatch = 4;
const searchTimeoutMs = 15_000;

function startScheduleRequest(parentSignal: AbortSignal) {
  const request = new AbortController();
  const cancel = () => request.abort();
  if (parentSignal.aborted) cancel();
  else parentSignal.addEventListener('abort', cancel, { once: true });
  const timeout = window.setTimeout(cancel, searchTimeoutMs);
  return {
    signal: request.signal,
    close: () => {
      window.clearTimeout(timeout);
      parentSignal.removeEventListener('abort', cancel);
      cancel();
    },
  };
}

async function fetchInitialSchedule(seasonId: string, signal: AbortSignal) {
  const request = startScheduleRequest(signal);
  try {
    const result = await fetchMatches(1, initialSearchSize, undefined, seasonId, undefined, request.signal);
    if (result.data.length < Math.min(initialSearchSize, result.total)) {
      return await fetchMatches(1, pageSize, undefined, seasonId, undefined, request.signal);
    }
    return result;
  } catch (error) {
    if (request.signal.aborted && !signal.aborted) {
      throw new DOMException('赛程加载超时，请重试', 'TimeoutError');
    }
    throw error;
  } finally {
    request.close();
  }
}

type LocatedMatchPage = { page: number; result: PaginatedResponse<Match> };
type MatchPageSearch = ({ kind: 'found' } & LocatedMatchPage) | { kind: 'missing' | 'incomplete' };

async function findMatchPage(
  matchId: string, firstPage: number, total: number, seasonId: string, signal: AbortSignal,
): Promise<MatchPageSearch> {
  const search = startScheduleRequest(signal);
  let failedPage = false;

  try {
    const lastPage = Math.ceil(total / pageSize);
    for (let start = firstPage; start <= lastPage && !search.signal.aborted; start += pagesPerBatch) {
      const pages = Array.from(
        { length: Math.min(pagesPerBatch, lastPage - start + 1) },
        (_, index) => start + index,
      );
      const found = await new Promise<LocatedMatchPage | null>(resolve => {
        void Promise.allSettled(pages.map(async page => {
          const result = await fetchMatches(page, pageSize, undefined, seasonId, undefined, search.signal);
          if (result.data.some(match => match.id === matchId)) resolve({ page, result });
        })).then(results => {
          failedPage ||= results.some(result => result.status === 'rejected');
          resolve(null);
        });
      });
      if (found) return { kind: 'found', ...found };
    }
    return { kind: failedPage || search.signal.aborted ? 'incomplete' : 'missing' };
  } finally {
    search.close();
  }
}

async function fetchCurrentMatchSeason(matchId: string, signal: AbortSignal) {
  const request = startScheduleRequest(signal);
  try {
    return (await fetchMatchById(matchId, request.signal))?.seasonId;
  } catch {
    return undefined;
  } finally {
    request.close();
  }
}

export const useMatchDirectory = (
  enabled = true,
  initialMatchId?: string | null,
  initialSeasonId?: string | null,
) => {
  const [matches, setMatches] = useState<Match[]>([]);
  const [matchStats, setMatchStats] = useState({ total: 0, completed: 0, scheduled: 0, ongoing: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [requestedPage, setRequestedPage] = useState(1);
  const [matchToFind, setMatchToFind] = useState(initialMatchId);
  const [refresh, setRefresh] = useState(0);
  const [total, setTotal] = useState(0);
  const [sortBy, setSortBy] = useState<SortOption>('date-desc');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [teamFilter, setTeamFilter] = useState('');
  const [availableTeams, setAvailableTeams] = useState<Team[]>([]);
  const [seasons, setSeasons] = useState<Season[] | null>(null);
  const [selectedSeasonId, setSelectedSeasonId] = useState('');
  // 返回链接里的赛季先用于请求赛程，赛季选择器收到列表后再确认。
  const pendingSeasonId = initialMatchId && seasons === null ? initialSeasonId : undefined;
  const scheduleSeasonId = selectedSeasonId || pendingSeasonId || '';

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const loadInitialData = async () => {
      try {
        const seasonsList = await fetchSeasons();
        if (!active) return;
        setSeasons(seasonsList);
        const activeSeason = seasonsList.find(season => season.status === 'active');
        const requestedSeason = seasonsList.find(season => season.id === initialSeasonId);
        const defaultSeason = initialMatchId ? requestedSeason : activeSeason ?? seasonsList[0];
        setSelectedSeasonId(current => current || defaultSeason?.id || '');
      } catch (loadError) {
        if (active) setSeasons([]);
        console.error('加载初始数据失败:', loadError);
      }
    };
    void loadInitialData();
    return () => { active = false; };
  }, [enabled, initialMatchId, initialSeasonId]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const loadSeasonTeams = async () => {
      if (!selectedSeasonId) {
        setAvailableTeams([]);
        setTeamFilter('');
        return;
      }

      try {
        const response = await fetchTeams(1, 100, selectedSeasonId);
        if (!active) return;
        const seasonTeams = response?.data || [];
        setAvailableTeams(seasonTeams);
        setTeamFilter(currentTeamId => (
          currentTeamId && !seasonTeams.some(team => team.id === currentTeamId) ? '' : currentTeamId
        ));
      } catch (loadError) {
        if (active) {
          setAvailableTeams([]);
          setTeamFilter('');
        }
        console.error('加载当前赛季球队失败:', loadError);
      }
    };

    void loadSeasonTeams();
    return () => { active = false; };
  }, [enabled, selectedSeasonId]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        const filteredTeamId = teamFilter === 'all' ? undefined : teamFilter;
        let page = requestedPage;
        let pageOffset = 0;
        let result = matchToFind
          ? await fetchInitialSchedule(scheduleSeasonId, signal)
          : await fetchMatches(page, pageSize, filteredTeamId, scheduleSeasonId, statusFilter);
        if (signal.aborted) return;

        if (matchToFind) {
          const matchIndex = result.data.findIndex(match => match.id === matchToFind);
          if (matchIndex >= 0) {
            // Use API order for page boundaries, then apply the UI sort within that page.
            page = Math.floor(matchIndex / pageSize) + 1;
            pageOffset = (page - 1) * pageSize;
          } else {
            const nextPage = Math.ceil(result.data.length / pageSize) + 1;
            const search = await findMatchPage(matchToFind, nextPage, result.total, scheduleSeasonId, signal);
            if (search.kind === 'found') {
              page = search.page;
              result = search.result;
            } else if (search.kind === 'missing' && scheduleSeasonId && scheduleSeasonId === initialSeasonId) {
              const currentSeasonId = await fetchCurrentMatchSeason(matchToFind, signal);
              if (signal.aborted) return;
              if (currentSeasonId && currentSeasonId !== scheduleSeasonId) {
                controller.abort();
                setSelectedSeasonId(currentSeasonId);
                return;
              }
            }
          }
        }

        if (signal.aborted) return;
        const pageMatches = result.data.slice(pageOffset, pageOffset + pageSize);
        const foundSeason = matchToFind
          ? pageMatches.find(match => match.id === matchToFind)?.seasonId
          : undefined;
        if (foundSeason && (!scheduleSeasonId || foundSeason === scheduleSeasonId)) {
          setSelectedSeasonId(current => current || foundSeason);
          if (!scheduleSeasonId) return;
        }
        const sortedMatches = sortMatches(pageMatches, sortBy);
        setCurrentPage(page);
        setMatches(sortedMatches);
        setTotal(result.total);
        setMatchStats(result.stats || {
          total: result.total,
          completed: sortedMatches.filter(match => match.status === 'completed').length,
          scheduled: sortedMatches.filter(match => match.status === 'scheduled').length,
          ongoing: sortedMatches.filter(match => match.status === 'in_progress').length,
        });
      } catch (loadError) {
        if (signal.aborted) return;
        if (loadError instanceof DOMException && loadError.name === 'TimeoutError') {
          setError(loadError.message);
          return;
        }
        setError('加载比赛数据失败');
        console.error('加载比赛数据失败:', loadError);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };

    void load();
    return () => controller.abort();
  }, [enabled, requestedPage, statusFilter, teamFilter, sortBy, scheduleSeasonId, matchToFind, initialSeasonId, refresh]);

  const changePage = (page: number) => {
    if (page < 1) return;
    setMatchToFind(null);
    setRequestedPage(page);
  };

  const changeSeason = (seasonId: string) => {
    changePage(1);
    setAvailableTeams([]);
    setTeamFilter('');
    setSelectedSeasonId(seasonId);
  };

  return {
    matches, matchStats, loading, error, currentPage, total, limit: pageSize,
    sortBy, statusFilter, teamFilter,
    setSortBy: (sort: SortOption) => { changePage(1); setSortBy(sort); },
    setStatusFilter: (status: StatusFilter) => { changePage(1); setStatusFilter(status); },
    setTeamFilter: (teamId: string) => { changePage(1); setTeamFilter(teamId); },
    availableTeams, seasons: seasons ?? [], selectedSeasonId, setSelectedSeasonId: changeSeason,
    upcomingMatches: selectUpcomingMatches(matches), changePage,
    reloadMatches: () => setRefresh(value => value + 1),
  };
};

