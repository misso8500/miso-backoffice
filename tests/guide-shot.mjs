// 업무 점검표(docs/guides) 미리보기 촬영. GUIDE_SHOTS=docs/guides/shots 일 때만, PC 폭(1000px 이상)에서만 찍는다.
// 테스트 흐름은 바꾸지 않는다: 찍는 시점만 표시한다.
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const root = process.env.GUIDE_SHOTS;

/** @param {import('playwright-core').Page} page @param {import('playwright-core').Locator|null} target 없으면 화면 전체 @param {string} name 예: 'calendar/before' @param {import('playwright-core').Locator[]} [mask] 실명이 보일 수 있는 칸 */
export async function guideShot(page, target, name, mask = []) {
  if (!root || (page.viewportSize()?.width ?? 0) < 1000) return;
  const path = `${root}/${name}.png`;
  await mkdir(dirname(path), { recursive: true });
  await page.locator('.work-operation-status').waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {});
  await page.addStyleTag({ content: '.development-indicator,.work-operation-status{visibility:hidden!important}' }).catch(() => {});
  if (target) await target.screenshot({ path, animations: 'disabled', mask });
  else await page.screenshot({ path, animations: 'disabled', mask });
}
