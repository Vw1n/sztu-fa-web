import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\/fonts\.(?:googleapis|gstatic)\.com\//, route => route.abort());
});

const teams = Array.from({ length: 8 }, (_, index) => ({
  id: `team-${index}`,
  teamName: `球队 ${index + 1}`,
}));
const match = {
  id: 'schedule-return',
  homeTeam: teams[0],
  awayTeam: teams[1],
  status: 'finished',
  matchDate: '2026-06-01T08:00:00Z',
  homeScore: 1,
  awayScore: 0,
};

async function withPendingTeams(page: Page, check: (release: () => void) => Promise<void>) {
  let release!: () => void;
  const pendingTeams = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/**', async route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/matches/missing-return')) return route.fulfill({ status: 404, json: {} });
    if (pathname.endsWith('/teams')) {
      await pendingTeams;
      return route.fulfill({ json: { data: teams, total: teams.length } });
    }
    if (pathname.endsWith('/matches')) return route.fulfill({ json: { data: [match], total: 1 } });
    return route.fulfill({ json: [] });
  });
  // Exercise the app's alignment even in browsers without automatic scroll anchoring.
  await page.goto('/matches/missing-return');
  await page.addStyleTag({ content: 'html { overflow-anchor: none; }' });

  try {
    await page.getByRole('link', { name: '返回赛程' }).click();
    await expect(page).toHaveURL(/\/#matches$/);
    await expect.poll(() => scheduleOffset(page)).toBeLessThan(5);
    await check(release);
  } finally {
    release();
  }
}

function scheduleOffset(page: Page) {
  return page.locator('#matches').evaluate(section => {
    const headerBottom = document.querySelector('header.header')!.getBoundingClientRect().bottom;
    return Math.abs(section.getBoundingClientRect().top - headerBottom - 4);
  });
}

test('the schedule heading stays aligned when returning from a missing match', async ({ page }) => {
  await page.clock.install();
  await withPendingTeams(page, async release => {
    const teamsSection = page.locator('#teams');
    const initialHeight = await teamsSection.evaluate(section => section.offsetHeight);
    await page.clock.fastForward(3000);
    release();
    await expect(teamsSection.locator('.teamCard')).toHaveCount(teams.length);
    await expect.poll(() => teamsSection.evaluate(section => section.offsetHeight)).toBeGreaterThan(initialHeight + 100);
    await expect.poll(() => scheduleOffset(page)).toBeLessThan(5);
    await expect(page.getByRole('button', { name: /赛程安排/ })).toBeInViewport();
  });
});

const historicalMatch = { ...match, seasonId: 'old-season' };
const oldSeasonMatches = Array.from({ length: 15 }, (_, index) => ({
  ...historicalMatch,
  id: `old-match-${index}`,
}));
const activeSeasonMatch = { ...match, id: 'active-match', seasonId: 'active-season' };
const firstScheduleRequest = /\/api\/v1\/matches\?page=1&limit=10&seasonId=old-season$/;
const matchDetailRequest = /\/api\/v1\/matches\/schedule-return$/;
const oldSeasonReturnUrl = '/?matchId=schedule-return&seasonId=old-season#matches';

async function routeSchedule(
  page: Page,
  { isListed = true, matchIndex = 12, pendingTeams = Promise.resolve(), pendingMatch = Promise.resolve(), pendingSeasons = Promise.resolve() }: {
    isListed?: boolean;
    matchIndex?: number;
    pendingTeams?: Promise<void>;
    pendingMatch?: Promise<void>;
    pendingSeasons?: Promise<void>;
  } = {},
) {
  await page.route('**/api/v1/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname.endsWith('/matches/schedule-return')) return route.fulfill({ json: historicalMatch });
    if (pathname.endsWith('/seasons')) {
      await pendingSeasons;
      return route.fulfill({ json: [
        { id: 'active-season', name: '当前赛季', status: 'active' },
        { id: 'old-season', name: '旧赛季', status: 'finished' },
      ] });
    }
    if (pathname.endsWith('/teams')) {
      await pendingTeams;
      return route.fulfill({ json: { data: teams, total: teams.length } });
    }
    if (pathname.endsWith('/matches')) {
      const fixtures = oldSeasonMatches.flatMap((game, index) => {
        if (index !== matchIndex) return [game];
        return isListed ? [historicalMatch] : [];
      });
      const seasonId = searchParams.get('seasonId');
      const matches = seasonId === 'old-season' ? fixtures : seasonId ? [activeSeasonMatch] : [activeSeasonMatch, ...fixtures];
      const selectedPage = Number(searchParams.get('page'));
      const limit = Number(searchParams.get('limit'));
      const data = matches.slice((selectedPage - 1) * limit, selectedPage * limit);
      if (data.some(game => game.id === historicalMatch.id)) await pendingMatch;
      return route.fulfill({
        json: { data, total: matches.length },
      });
    }
    return route.fulfill({ json: [] });
  });
}

function matchCenterOffset(page: Page) {
  return page.locator('[data-schedule-match-id="schedule-return"]').evaluate(card => {
    const rect = card.getBoundingClientRect();
    const headerHeight = document.querySelector('header.header')!.getBoundingClientRect().bottom;
    const dockHeight = document.querySelector('.mobileDock')?.getBoundingClientRect().height ?? 0;
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    return Math.abs(rect.top + rect.height / 2 - (headerHeight + viewportHeight - dockHeight) / 2);
  });
}

test('highlights only the centered match for one interval even when the layout changes again', async ({ page }) => {
  let releaseMatch!: () => void;
  let releaseTeams!: () => void;
  const pendingMatch = new Promise<void>(resolve => { releaseMatch = resolve; });
  const pendingTeams = new Promise<void>(resolve => { releaseTeams = resolve; });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await routeSchedule(page, { matchIndex: 8, pendingMatch, pendingTeams });

  try {
    await page.goto('/matches/schedule-return');
    await page.getByRole('link', { name: '返回赛程' }).click();
    const highlighted = page.locator('[data-schedule-return-highlight]');
    const matchCard = page.locator('[data-schedule-match-id="schedule-return"]');
    const ringOpacity = () => matchCard.evaluate(card => getComputedStyle(card, '::after').opacity);
    await expect.poll(() => scheduleOffset(page)).toBeLessThan(5);
    await expect(highlighted).toHaveCount(0);
    await page.clock.fastForward(3000);
    releaseMatch();

    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toHaveAttribute('data-schedule-match-id', 'schedule-return');
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
    await expect.poll(ringOpacity).toBe('1');
    const highlight = await matchCard.evaluate(card => {
      const halo = getComputedStyle(card, '::before');
      return {
        ringWidth: getComputedStyle(card, '::after').borderTopWidth,
        animation: halo.animationName,
        pulses: halo.animationIterationCount,
      };
    });
    expect(highlight).toEqual({ ringWidth: '3px', animation: 'schedule-return-halo', pulses: '2' });
    await page.clock.fastForward(1000);
    await expect(highlighted).toHaveCount(1);

    await page.clock.fastForward(1500);
    await expect(highlighted).toHaveCount(0);
    await expect.poll(ringOpacity).toBe('0');
    expect(await matchCard.evaluate(card => getComputedStyle(card, '::before').animationName)).toBe('none');
    releaseTeams();
    await expect(page.locator('#teams .teamCard')).toHaveCount(teams.length);
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
    await expect(highlighted).toHaveCount(0);
  } finally {
    releaseMatch();
    releaseTeams();
  }
});

test('keeps a static outline while reduced motion is enabled', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await routeSchedule(page, { matchIndex: 8 });
  await page.goto(oldSeasonReturnUrl);

  const card = page.locator('[data-schedule-match-id="schedule-return"]');
  await expect(card).toHaveAttribute('data-schedule-return-highlight', '');
  const styles = await card.evaluate(element => {
    const outline = getComputedStyle(element, '::after');
    return {
      ringWidth: outline.borderTopWidth,
      ringOpacity: outline.opacity,
      transition: outline.transitionProperty,
      animation: getComputedStyle(element, '::before').animationName,
    };
  });
  expect(styles).toEqual({ ringWidth: '3px', ringOpacity: '1', transition: 'none', animation: 'none' });

  await page.clock.fastForward(2500);
  await expect(card).not.toHaveAttribute('data-schedule-return-highlight', '');
  expect(await card.evaluate(element => getComputedStyle(element, '::after').opacity)).toBe('0');
});

test('returns to page two with one schedule request and displays the same five matches as normal pagination', async ({ page }) => {
  const scheduleRequests: URLSearchParams[] = [];
  let detailRequests = 0;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/v1/matches') scheduleRequests.push(url.searchParams);
    if (matchDetailRequest.test(request.url())) detailRequests++;
  });
  await routeSchedule(page, { matchIndex: 8 });
  await page.goto('/matches/schedule-return');
  const returnLink = page.getByRole('link', { name: '返回赛程' });
  await expect(returnLink).toBeVisible();
  const detailRequestsBeforeReturn = detailRequests;
  await returnLink.click();
  const activePage = page.locator('#matches .paginationNumber.active');
  await expect(activePage).toHaveText('2');
  await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
  const cards = page.locator('#matches [data-schedule-match-id]');
  const readIds = () => cards.evaluateAll(elements => elements.map(card => card.getAttribute('data-schedule-match-id')));
  const arrived = await readIds();
  expect(arrived).toEqual(['old-match-5', 'old-match-6', 'old-match-7', 'schedule-return', 'old-match-9']);
  expect(scheduleRequests.map(params => [params.get('page'), params.get('limit')])).toEqual([['1', '10']]);
  expect(detailRequests).toBe(detailRequestsBeforeReturn);

  const pagination = page.locator('#matches .pagination');
  await pagination.getByRole('button', { name: '1', exact: true }).click();
  await expect(activePage).toHaveText('1');
  await pagination.getByRole('button', { name: '2', exact: true }).click();
  await expect(activePage).toHaveText('2');
  expect(await readIds()).toEqual(arrived);
  expect(scheduleRequests.map(params => [params.get('page'), params.get('limit')])).toEqual([
    ['1', '10'], ['1', '5'], ['2', '5'],
  ]);
});

test('offers a retry when the first schedule request times out and still locates the match', async ({ page }) => {
  let releaseMatch!: () => void;
  const pendingMatch = new Promise<void>(resolve => { releaseMatch = resolve; });
  await page.clock.install();
  await routeSchedule(page, { matchIndex: 8, pendingMatch });

  try {
    await page.goto('/matches/schedule-return');
    const requested = page.waitForRequest(firstScheduleRequest);
    await page.getByRole('link', { name: '返回赛程' }).click();
    await requested;

    await page.clock.fastForward(15_100);
    await expect(page.getByText('赛程加载超时，请重试', { exact: true })).toBeVisible();
    await expect(page.locator('#matches .loadingSpinner')).toHaveCount(0);

    releaseMatch();
    const retried = page.waitForRequest(firstScheduleRequest);
    await page.getByRole('button', { name: '重新加载', exact: true }).click();
    await retried;
    await expect(page.locator('#matches .paginationNumber.active')).toHaveText('2');
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
    await expect(page.locator('[data-schedule-return-highlight]')).toHaveAttribute(
      'data-schedule-match-id', 'schedule-return',
    );
  } finally {
    releaseMatch();
  }
});

test('the five-match fallback shares the first request timeout', async ({ page }) => {
  let releaseInitialBatch!: () => void;
  let releaseMatch!: () => void;
  const pendingInitialBatch = new Promise<void>(resolve => { releaseInitialBatch = resolve; });
  const pendingMatch = new Promise<void>(resolve => { releaseMatch = resolve; });
  await page.clock.install();
  await routeSchedule(page, { matchIndex: 2, pendingMatch });
  await page.route(firstScheduleRequest, async route => {
    await pendingInitialBatch;
    return route.fulfill({ json: { data: oldSeasonMatches.slice(0, 5), total: oldSeasonMatches.length } });
  });

  try {
    const requested = page.waitForRequest(firstScheduleRequest);
    await page.goto('/?matchId=schedule-return&seasonId=old-season#matches');
    await requested;
    await page.clock.fastForward(10_000);
    await expect(page.locator('#matches .loadingSpinner')).toBeVisible();

    const fallbackRequested = page.waitForRequest(/\/api\/v1\/matches\?page=1&limit=5&seasonId=old-season$/);
    releaseInitialBatch();
    await fallbackRequested;
    await page.clock.fastForward(5_100);
    await expect(page.getByText('赛程加载超时，请重试', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible();
  } finally {
    releaseInitialBatch();
    releaseMatch();
  }
});

test('changing filters cancels the first schedule request without showing a timeout', async ({ page }) => {
  let releaseMatch!: () => void;
  const pendingMatch = new Promise<void>(resolve => { releaseMatch = resolve; });
  await page.clock.install();
  await routeSchedule(page, { matchIndex: 8, pendingMatch });

  try {
    const requested = page.waitForRequest(firstScheduleRequest);
    await page.goto('/?matchId=schedule-return&seasonId=old-season#matches');
    await requested;
    await expect(page.locator('#matches .season-selector-container select')).toHaveValue('old-season');

    const cancelled = page.waitForEvent('requestfailed', request => firstScheduleRequest.test(request.url()));
    const status = page.locator('#matches .filter-item-wrapper').filter({ hasText: '比赛状态' });
    await status.getByRole('combobox').selectOption('completed');
    await cancelled;
    await expect(page.locator('#matches .matchCard')).toHaveCount(5);

    await page.clock.fastForward(15_100);
    await expect(page.locator('#matches .errorMessage')).toHaveCount(0);
    await expect(status.getByRole('combobox')).toHaveValue('completed');
  } finally {
    releaseMatch();
  }
});

test('returns to the old season and centers the match on page three after a late layout change', async ({ page }) => {
  let releaseTeams!: () => void;
  const pendingTeams = new Promise<void>(resolve => { releaseTeams = resolve; });
  const scheduleRequests: URLSearchParams[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/v1/matches') scheduleRequests.push(url.searchParams);
  });
  await routeSchedule(page, { pendingTeams });
  try {
    await page.goto('/matches/schedule-return');
    await page.addStyleTag({ content: 'html { overflow-anchor: none; }' });
    await page.getByRole('link', { name: '返回赛程' }).click();
    await expect(page).toHaveURL(/\?matchId=schedule-return&seasonId=old-season#matches$/);
    await expect(page.locator('#matches .season-selector-container select')).toHaveValue('old-season');
    await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
    expect(scheduleRequests.map(params => [params.get('page'), params.get('limit')])).toEqual([['1', '10'], ['3', '5']]);

    const teamsSection = page.locator('#teams');
    const initialHeight = await teamsSection.evaluate(section => section.offsetHeight);
    releaseTeams();
    await expect(teamsSection.locator('.teamCard')).toHaveCount(teams.length);
    await expect.poll(() => teamsSection.evaluate(section => section.offsetHeight)).toBeGreaterThan(initialHeight + 100);
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);

    await page.reload();
    await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);

    await page.locator('#matches .pagination').getByRole('button', { name: '2', exact: true }).click();
    await expect(page.locator('#matches .paginationNumber.active')).toHaveText('2');
    await expect(page.locator('[data-schedule-match-id="schedule-return"]')).toHaveCount(0);
  } finally {
    releaseTeams();
  }
});

test('centers the match before the season list returns and keeps the loaded page', async ({ page }) => {
  let releaseSeasons!: () => void;
  const pendingSeasons = new Promise<void>(resolve => { releaseSeasons = resolve; });
  const scheduleRequests: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/v1/matches' && url.searchParams.has('page')) {
      scheduleRequests.push(url.search);
    }
  });
  await routeSchedule(page, { pendingSeasons });
  try {
    await page.goto('/matches/schedule-return');
    await page.getByRole('link', { name: '返回赛程' }).click();
    const season = page.locator('#matches .season-selector-container select');
    await expect(season).toHaveCount(0);
    await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
    const before = scheduleRequests.length;

    releaseSeasons();
    await expect(season).toHaveValue('old-season');
    await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
    expect(scheduleRequests).toHaveLength(before);
  } finally {
    releaseSeasons();
  }
});

test('resolves the season from the schedule when only the match ID is provided', async ({ page }) => {
  await routeSchedule(page);
  await page.goto('/?matchId=schedule-return#matches');
  await expect(page.locator('#matches .season-selector-container select')).toHaveValue('old-season');
  await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
  await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
});

test('recovers from an outdated season ID in the return link', async ({ page }) => {
  await routeSchedule(page);
  await page.goto('/?matchId=schedule-return&seasonId=outdated-season#matches');
  await expect(page.locator('#matches .season-selector-container select')).toHaveValue('old-season');
  await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
  await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
});

test('locates and highlights a moved match when the old season is still valid', async ({ page }) => {
  const movedMatch = { ...historicalMatch, seasonId: 'active-season' };
  const activeMatches = [
    ...oldSeasonMatches.slice(0, 8).map(game => ({ ...game, seasonId: movedMatch.seasonId })),
    movedMatch,
  ];
  let detail = historicalMatch;
  await routeSchedule(page, { isListed: false });
  await page.route(matchDetailRequest, route => route.fulfill({ json: detail }));
  await page.route(
    url => url.pathname === '/api/v1/matches' && url.searchParams.get('seasonId') === movedMatch.seasonId,
    route => {
      const params = new URL(route.request().url()).searchParams;
      const limit = Number(params.get('limit'));
      const start = (Number(params.get('page')) - 1) * limit;
      return route.fulfill({ json: { data: activeMatches.slice(start, start + limit), total: activeMatches.length } });
    },
  );

  await page.goto('/matches/schedule-return');
  const returnLink = page.getByRole('link', { name: '返回赛程' });
  await expect(returnLink).toHaveAttribute('href', oldSeasonReturnUrl);
  detail = movedMatch;

  const requests: string[] = [];
  page.on('request', request => {
    const { pathname, searchParams } = new URL(request.url());
    const season = searchParams.get('seasonId');
    if (pathname === '/api/v1/matches' && season) requests.push(`${season}:${searchParams.get('page')}`);
    if (matchDetailRequest.test(request.url())) requests.push('detail');
  });
  await returnLink.click();

  await expect(page.locator('#matches .season-selector-container select')).toHaveValue('active-season');
  await expect(page.locator('#matches .paginationNumber.active')).toHaveText('2');
  await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
  await expect(page.locator('[data-schedule-return-highlight]')).toHaveAttribute('data-schedule-match-id', 'schedule-return');
  expect(requests).toEqual(['old-season:1', 'old-season:3', 'detail', 'active-season:1']);
});

for (const { scenario, detail, season, visibleMatches } of [
  { scenario: 'the match has been deleted', detail: null, season: 'old-season', visibleMatches: 5 },
  { scenario: 'the season has not changed', detail: historicalMatch, season: 'old-season', visibleMatches: 5 },
  { scenario: 'the match is missing from its new season', detail: activeSeasonMatch, season: 'active-season', visibleMatches: 1 },
]) {
  test(`keeps the schedule available when ${scenario}`, async ({ page }) => {
    let detailRequests = 0;
    await routeSchedule(page, { isListed: false });
    await page.route(matchDetailRequest, route => {
      detailRequests++;
      if (!detail) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: { ...detail, id: historicalMatch.id } });
    });

    await page.goto(oldSeasonReturnUrl);
    await expect(page.locator('#matches .season-selector-container select')).toHaveValue(season);
    await expect(page.locator('#matches .matchCard')).toHaveCount(visibleMatches);
    await expect(page.locator('[data-schedule-match-id="schedule-return"]')).toHaveCount(0);
    await expect.poll(() => scheduleOffset(page)).toBeLessThan(5);
    expect(detailRequests).toBe(1);
  });
}

test('keeps the original schedule if a page fails during the match search', async ({ page }) => {
  let detailRequests = 0;
  page.on('request', request => {
    if (matchDetailRequest.test(request.url())) detailRequests++;
  });
  await routeSchedule(page, { isListed: false });
  await page.route(/\/api\/v1\/matches\?page=3&limit=5&seasonId=old-season$/, route => {
    return route.fulfill({ status: 503, json: {} });
  });

  await page.goto(oldSeasonReturnUrl);
  await expect(page.locator('#matches .matchCard')).toHaveCount(5);
  await expect.poll(() => scheduleOffset(page)).toBeLessThan(5);
  expect(detailRequests).toBe(0);
});

test('keeps the original schedule if the extra detail request times out', async ({ page }) => {
  let releaseDetail!: () => void;
  const pendingDetail = new Promise<void>(resolve => { releaseDetail = resolve; });
  await page.clock.install();
  await routeSchedule(page, { isListed: false });
  await page.route(matchDetailRequest, async route => {
    await pendingDetail;
    return route.fulfill({ json: historicalMatch });
  });

  try {
    const requested = page.waitForRequest(matchDetailRequest);
    await page.goto(oldSeasonReturnUrl);
    await requested;
    await page.clock.fastForward(15_100);
    await expect(page.locator('#matches .matchCard')).toHaveCount(5);
    await expect(page.locator('#matches .errorMessage')).toHaveCount(0);
    await expect.poll(() => scheduleOffset(page)).toBeLessThan(5);
  } finally {
    releaseDetail();
  }
});

test('falls back to the schedule heading if the match is no longer listed', async ({ page }) => {
  await routeSchedule(page, { isListed: false });
  await page.goto('/matches/schedule-return');
  await page.getByRole('link', { name: '返回赛程' }).click();
  await expect(page.locator('#matches .matchCard')).toHaveCount(5);
  await expect(page.locator('#matches .paginationNumber.active')).toHaveText('1');
  await expect(page.locator('[data-schedule-match-id="schedule-return"]')).toHaveCount(0);
  await expect.poll(() => scheduleOffset(page)).toBeLessThan(5);
});

test('does not center a late match after the user has scrolled away', async ({ page }) => {
  let releaseMatch!: () => void;
  const pendingMatch = new Promise<void>(resolve => { releaseMatch = resolve; });
  await routeSchedule(page, { pendingMatch });
  await page.goto('/matches/schedule-return');
  await page.addStyleTag({ content: 'html { overflow-anchor: none; }' });
  try {
    await page.getByRole('link', { name: '返回赛程' }).click();
    await expect.poll(() => scheduleOffset(page)).toBeLessThan(5);
    await page.locator('#matches').dispatchEvent('touchmove');
    await page.evaluate(() => window.scrollBy({ top: -500, behavior: 'instant' }));
    await expect.poll(() => scheduleOffset(page)).toBeGreaterThan(200);
    const position = await page.evaluate(() => window.scrollY);
    releaseMatch();
    await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
    await expect.poll(() => matchCenterOffset(page)).toBeGreaterThan(200);
    await expect(page.locator('[data-schedule-return-highlight]')).toHaveCount(0);
    await expect.poll(() => page.evaluate(y => Math.abs(window.scrollY - y), position)).toBeLessThan(5);
  } finally {
    releaseMatch();
  }
});

test('late team data respects the position after manual wheel or touch scrolling', async ({ page }) => {
  await withPendingTeams(page, async release => {
    if (page.viewportSize()!.width < 600) {
      await page.locator('#matches').dispatchEvent('touchmove');
      await page.evaluate(() => window.scrollBy({ top: -500, behavior: 'instant' }));
    } else {
      await page.mouse.move(500, 300);
      await page.mouse.wheel(0, -500);
    }
    await expect.poll(() => scheduleOffset(page)).toBeGreaterThan(200);
    const position = await page.evaluate(() => window.scrollY);
    release();
    await expect(page.locator('#teams .teamCard')).toHaveCount(teams.length);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect.poll(() => page.evaluate(y => Math.abs(window.scrollY - y), position)).toBeLessThan(5);
  });
});
