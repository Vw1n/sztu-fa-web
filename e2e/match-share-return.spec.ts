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
    if (pathname.endsWith('/matches/schedule-return')) return route.fulfill({ json: match });
    if (pathname.endsWith('/teams')) {
      await pendingTeams;
      return route.fulfill({ json: { data: teams, total: teams.length } });
    }
    if (pathname.endsWith('/matches')) return route.fulfill({ json: { data: [match], total: 1 } });
    return route.fulfill({ json: [] });
  });
  // Exercise the app's alignment even in browsers without automatic scroll anchoring.
  await page.goto('/matches/schedule-return');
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

test('returning to the schedule stays aligned when teams finish loading late', async ({ page }) => {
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
