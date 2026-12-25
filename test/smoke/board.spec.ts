import { expect, test } from '@playwright/test';

test('board-mounted gate examples run on the real circuit simulator', async ({ page }) => {
  await page.goto('/');
  const start = page.getByRole('button', { name: '开始' });
  if ((await start.count()) > 0) await start.click();

  await page.getByRole('button', { name: '章节地图' }).click();
  await expect(page.locator('.screen-map')).toBeVisible();
  await expect(page.locator('.map-lab-open')).toHaveCount(0);

  await page.locator('.map-example-open[data-example="boardLogicGates"]').click();
  await expect(page.locator('.screen-board')).toBeVisible();
  await expect(page.locator('.shell-status')).toContainText('已载入示例：板载逻辑门演示');
  await expect(page.locator('.board-mount')).toBeVisible();
  await expect(page.locator('.board-mount-key')).toHaveCount(9);
  await expect(page.locator('.board-mount-led')).toHaveCount(5);

  // 全 0 输入：NOT 0 与 NAND(0,0) 亮，其余灭。
  await expect(page.locator('.board-mount-led[data-led="11"]')).toHaveClass(/board-mount-led--on/);
  await expect(page.locator('.board-mount-led[data-led="10"]')).toHaveClass(/board-mount-led--on/);
  await expect(page.locator('.board-mount-led[data-led="13"]')).not.toHaveClass(/board-mount-led--on/);

  // 按按钮 0、1 → AND → D13；按 4 → NOT → D11 灭。
  await page.locator('.board-mount-key[data-button="0"]').click();
  await page.locator('.board-mount-key[data-button="1"]').click();
  await expect(page.locator('.board-mount-led[data-led="13"]')).toHaveClass(/board-mount-led--on/);
  await page.locator('.board-mount-key[data-button="4"]').click();
  await expect(page.locator('.board-mount-led[data-led="11"]')).not.toHaveClass(/board-mount-led--on/);

  // 返回地图，载入板载全加器：按钮 0/1/2 = A/B/Cin，五灯显示 A/B/Cin/Cout/Sum。
  await page.getByRole('button', { name: '章节地图' }).click();
  await page.locator('.map-example-open[data-example="boardFullAdder"]').click();
  await expect(page.locator('.shell-status')).toContainText('已载入示例：板载全加器演示');
  await expect(page.locator('.board-mount-key[data-button="3"]')).toBeDisabled();
  await page.locator('.board-mount-key[data-button="0"]').click();
  await page.locator('.board-mount-key[data-button="1"]').click();
  await page.locator('.board-mount-key[data-button="2"]').click();
  for (const led of ['13', '12', '11', '10', '9']) {
    await expect(page.locator(`.board-mount-led[data-led="${led}"]`)).toHaveClass(/board-mount-led--on/);
  }

  // 8 位基础门加法器也可以一键载入沙盒。
  await page.getByRole('button', { name: '章节地图' }).click();
  await page.locator('.map-example-open[data-example="adder8Gates"]').click();
  await expect(page.locator('.shell-status')).toContainText('已载入示例：8 位加法器（基础门）');
  await expect(page.locator('.board-mount')).toBeHidden();
});
