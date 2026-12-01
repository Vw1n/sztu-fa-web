import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import { BASE_URL } from '../../api/http';

vi.mock('../../components/common/MotionEffects', () => ({ default: () => null }));

const match = {
  homeTeam: { teamName: '测试主队' },
  awayTeam: { teamName: '测试客队' },
  homeScore: 0,
  awayScore: 0,
  status: 'finished',
  lineups: [
    { playerId: 'missing', teamType: 'home', lineupType: 'starting', player: { name: '缺号球员' } },
    { playerId: 'zero', teamType: 'home', lineupType: 'starting', player: { name: '零号球员', jerseyNumber: 0 } },
  ],
  events: [],
};

function openMatch(id = 'sample') {
  return render(<MemoryRouter initialEntries={[`/matches/${id}`]}><App /></MemoryRouter>);
}

describe('比赛分享路由', () => {
  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('按路由 ID 读取详情，并显示空事件及已确认的阵容号码格式', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(match));
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValueOnce(undefined);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    openMatch('sample%20id');

    expect(await screen.findByText('暂无比赛事件')).toBeVisible();
    expect(screen.queryByText('比赛结束')).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: '比赛比分' })).toHaveTextContent('0:0');
    expect(screen.getByRole('link', { name: '返回赛程' })).toHaveAttribute('href', '/#matches');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      `${BASE_URL}/matches/sample%20id`,
      { signal: expect.any(AbortSignal), cache: 'no-store' },
    );

    fireEvent.click(screen.getByRole('tab', { name: '双方阵容' }));
    expect(screen.getByText('缺号球员').closest('li')).toHaveTextContent('#缺号球员');
    expect(screen.getByText('零号球员').closest('li')).toHaveTextContent('#0零号球员');

    const copy = screen.getByRole('button', { name: '复制比赛链接' });
    const expectedUrl = new URL('/matches/sample%20id', window.location.origin).href;
    fireEvent.click(copy);
    expect(await screen.findByText('已复制比赛链接')).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(expectedUrl);

    writeText.mockRejectedValueOnce(new Error('剪贴板不可用'));
    fireEvent.click(copy);
    expect(await screen.findByRole('textbox', { name: '比赛链接' })).toHaveValue(expectedUrl);
  });

  it('显示无效比赛提示及同站赛程入口', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({}, { status: 404 })));
    openMatch('missing');

    expect(await screen.findByText('比赛不存在。')).toBeVisible();
    expect(screen.getByRole('link', { name: '返回赛程' })).toHaveAttribute('href', '/#matches');
  });

  it('超时后取消请求并允许重试', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce((_input, init) => new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      }))
      .mockResolvedValueOnce(Response.json(match));
    vi.stubGlobal('fetch', fetchMock);
    openMatch();

    await act(() => vi.advanceTimersByTimeAsync(15_000));
    const firstSignal = fetchMock.mock.calls[0][1]?.signal;
    expect(firstSignal?.aborted).toBe(true);
    expect(screen.getByRole('alert')).toHaveTextContent('比赛加载超时，请重试。');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '重试' }));
    });
    expect(screen.getByText('暂无比赛事件')).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]?.signal).not.toBe(firstSignal);
  });
});
