// Shared by the *-ui.mjs tests: open a screen the way a person would.
// PC: the 관리 메뉴 sidebar (or a top-tab dropdown). Phones (≤620px): the 아래쪽 메뉴 tab bar and its screen sheet.
import { navGroups, viewTitles } from '../src/lib/navigation.ts';

const groupOfTitle = Object.fromEntries(navGroups.flatMap(group => group.views.map(view => [viewTitles[view], group])));

export async function openScreen(page, title) {
  const group = groupOfTitle[title];
  if (!group) throw new Error(`unknown screen ${title}`);
  const tabs = page.getByRole('navigation', { name: '아래쪽 메뉴' }), menu = page.getByRole('navigation', { name: '관리 메뉴' });
  await page.locator('nav[aria-label="아래쪽 메뉴"]:visible, nav[aria-label="관리 메뉴"]:visible').first().waitFor({ timeout: 15000 });
  if (await tabs.isVisible()) {
    const tab = tabs.getByRole('button', { name: group.tabLabel, exact: true });
    if (group.views.length === 1) { await tab.click(); return; }
    const sheet = page.getByRole('dialog', { name: `${group.title} 화면 목록` });
    if (!(await sheet.isVisible())) await tab.click();
    const item = sheet.getByRole('button', { name: title, exact: true }), current = sheet.getByRole('button', { name: `✓ ${title} (지금 화면)`, exact: true });
    await item.or(current).click();
    return;
  }
  const item = menu.getByRole('button', { name: title, exact: true });
  if (!(await item.isVisible())) await menu.getByRole('button', { name: group.title, exact: true }).click();
  await item.click();
}
