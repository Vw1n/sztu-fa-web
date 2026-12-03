import { expect, test, type Page } from '@playwright/test';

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
  id: index === 12 ? historicalMatch.id : `old-match-${index}`,
}));
const activeSeasonMatch = { ...match, id: 'active-match', seasonId: 'active-season' };

async function routeSchedule(
  page: Page,
  { isListed = true, pendingTeams = Promise.resolve(), pendingMatch = Promise.resolve() }: {
    isListed?: boolean;
    pendingTeams?: Promise<void>;
    pendingMatch?: Promise<void>;
  } = {},
) {
  await page.route('**/api/v1/**', async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname.endsWith('/matches/schedule-return')) return route.fulfill({ json: historicalMatch });
    if (pathname.endsWith('/seasons')) {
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
      const fixtures = oldSeasonMatches.filter(game => isListed || game.id !== historicalMatch.id);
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

test('returns to the old season and centers the match on page three after a late layout change', async ({ page }) => {
  let releaseTeams!: () => void;
  const pendingTeams = new Promise<void>(resolve => { releaseTeams = resolve; });
  await routeSchedule(page, { pendingTeams });
  try {
    await page.goto('/matches/schedule-return');
    await page.addStyleTag({ content: 'html { overflow-anchor: none; }' });
    await page.getByRole('link', { name: '返回赛程' }).click();
    await expect(page).toHaveURL(/\?matchId=schedule-return&seasonId=old-season#matches$/);
    await expect(page.locator('#matches .season-selector-container select')).toHaveValue('old-season');
    await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
    await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);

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

test('resolves the season from the schedule when only the match ID is provided', async ({ page }) => {
  await routeSchedule(page);
  await page.goto('/?matchId=schedule-return#matches');
  await expect(page.locator('#matches .season-selector-container select')).toHaveValue('old-season');
  await expect(page.locator('#matches .paginationNumber.active')).toHaveText('3');
  await expect.poll(() => matchCenterOffset(page)).toBeLessThan(8);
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
