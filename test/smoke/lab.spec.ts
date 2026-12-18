import { expect, test } from '@playwright/test';

test('board lab runs the five virtual board modes, returns to the map and loads an example', async ({ page }) => {
  await page.goto('/');
  const start = page.getByRole('button', { name: '开始' });
  if ((await start.count()) > 0) await start.click();

  await page.getByRole('button', { name: '章节地图' }).click();
  await expect(page.locator('.screen-map')).toBeVisible();
  await page.locator('.map-lab-open').click();
  await expect(page.locator('.screen-lab')).toBeVisible();
  await expect(page.locator('.screen-map')).toBeHidden();
  await expect(page.locator('.screen-board')).toBeHidden();
  await expect(page.locator('.shell-name')).toHaveText('开发板实验室');
  await expect(page.locator('.lab-key')).toHaveCount(9);
  await expect(page.locator('.lab-led')).toHaveCount(5);
  await expect(page.locator('.lab-readout-bits')).toContainText('00110');
  await expect(page.locator('.lab-flash-go')).toBeVisible();
  await expect(page.locator('.lab-flash-total')).toBeVisible();

  // 逻辑门：按 0、1 让 D13 亮，读数从 6 变成 22。
  await page.locator('.lab-key[data-button="0"]').click();
  await page.locator('.lab-key[data-button="1"]').click();
  await expect(page.locator('.lab-readout-bits')).toContainText('10110');
  await expect(page.locator('.lab-readout-value')).toHaveText('= 22');

  // 全加器：A=B=Cin=1 时 Sum=1、Cout=1。
  await page.locator('.lab-mode[data-mode="full-adder"]').click();
  await page.locator('.lab-key[data-button="0"]').click();
  await page.locator('.lab-key[data-button="1"]').click();
  await page.locator('.lab-key[data-button="2"]').click();
  await expect(page.locator('.lab-readout-value')).toHaveText('SUM=1 COUT=1');
  await expect(page.locator('.lab-detail')).toContainText('A=1，B=1，Cin=1 → Sum=1，Cout=1');

  // 计数器：短按一次加一。
  await page.locator('.lab-mode[data-mode="counter"]').click();
  await page.locator('.lab-key[data-button="0"]').click();
  await expect(page.locator('.lab-readout-value')).toHaveText('= 1');

  // 两步加法器：3 + 4 = 7，输入 B 时 D13 闪烁。
  await page.locator('.lab-mode[data-mode="adder"]').click();
  await page.locator('.lab-key[data-button="1"]').click();
  await page.locator('.lab-key[data-button="2"]').click();
  await page.locator('.lab-key[data-button="0"]').click();
  await expect(page.locator('.lab-led[data-bit="4"]')).toHaveClass(/lab-led--blink/);
  await page.locator('.lab-key[data-button="3"]').click();
  await page.locator('.lab-key[data-button="0"]').click();
  await expect(page.locator('.lab-detail')).toContainText('3 + 4 = 7');
  await expect(page.locator('.lab-readout-value')).toHaveText('= 7');

  // 计算器：3 + 4 = 7。
  await page.locator('.lab-mode[data-mode="calculator"]').click();
  await page.locator('.lab-key[data-button="0"]').click();
  await page.locator('.lab-key[data-button="1"]').click();
  await page.locator('.lab-key[data-button="5"]').click();
  await page.locator('.lab-key[data-button="2"]').click();
  await page.locator('.lab-key[data-button="4"]').click();
  await expect(page.locator('.lab-detail')).toContainText('3 + 4 = 7');
  await expect(page.locator('.lab-readout-value')).toHaveText('= 7');
  await page.screenshot({ path: 'test-results/smoke-board-lab.png' });

  // 回到地图时实验室屏幕隐藏；地图上的内置示例可以一键载入沙盒。
  await page.getByRole('button', { name: '章节地图' }).click();
  await expect(page.locator('.screen-lab')).toBeHidden();
  await expect(page.locator('.screen-map')).toBeVisible();
  await page.locator('.map-example-open[data-example="multiplier8"]').click();
  await expect(page.locator('.screen-map')).toBeHidden();
  await expect(page.locator('.screen-board')).toBeVisible();
  await expect(page.locator('.shell-bar')).toContainText('沙盒');
  await expect(page.locator('.shell-status')).toContainText('已载入示例：8 位乘法器');
});
