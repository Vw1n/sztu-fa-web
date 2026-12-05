import type { Match, PaginatedResponse } from '../types';
import { BASE_URL, apiFetch, normalizeMatchStatus } from './http';

export async function fetchMatches(
  page: number = 1,
  limit: number = 10,
  teamId?: string,
  seasonId?: string,
  status?: string,
  signal?: AbortSignal,
): Promise<PaginatedResponse<Match>> {
  let url = `${BASE_URL}/matches?page=${page}&limit=${limit}`;
  if (teamId) url += `&teamId=${teamId}`;
  if (seasonId) url += `&seasonId=${encodeURIComponent(seasonId)}`;
  if (status && status !== 'all') {
    let backendStatus = status;
    if (status === 'completed') backendStatus = 'finished';
    else if (status === 'in_progress') backendStatus = 'ongoing';
    url += `&status=${backendStatus}`;
  }

  const response = await apiFetch(url, signal ? { signal } : undefined);
  if (!response.ok) {
    throw new Error('获取比赛列表失败');
  }
  const result = await response.json();
  if (result && Array.isArray(result.data)) {
    result.data = result.data.map(normalizeMatchStatus);
  }
  return result;
}

export class MatchNotFoundError extends Error {
  constructor() {
    super('比赛不存在');
    this.name = 'MatchNotFoundError';
  }
}

export async function fetchMatchById(id: string, signal?: AbortSignal): Promise<Match> {
  const response = await apiFetch(
    `${BASE_URL}/matches/${encodeURIComponent(id)}`,
    signal ? { signal, cache: 'no-store' } : undefined,
  );
  if (!response.ok) {
    if (response.status === 404) throw new MatchNotFoundError();
    throw new Error('获取比赛详情失败');
  }
  const result = await response.json();
  return normalizeMatchStatus(result);
}

