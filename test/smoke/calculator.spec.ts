import { expect, test } from '@playwright/test';

test('scientific calculator runs through the panel buttons and shows a 16-bit result', async ({ page }) => {
  await page.goto('/');
  const start = page.getByRole('button', { name: '开始' });
  if ((await start.count()) > 0) await start.click();

  await page.getByRole('button', { name: '章节地图' }).click();
  await page.locator('.map-example-open[data-example="scientificCalculator8Gates"]').click();
  await expect(page.locator('.screen-board')).toBeVisible();
  await expect(page.locator('.shell-status')).toContainText('已载入示例：8 位科学计算器（基础门）');

  const rows = page.locator('.io-pin');
  await expect(rows).toHaveCount(11);
  // Row 0 = IN_A (8 bits), row 1 = IN_B, rows 2..8 = seven operator buttons, row 9 = =, row 10 = OUT_R.
  const row = (index: number) => rows.nth(index);
  const setBit = async (rowIndex: number, cellIndex: number): Promise<void> => {
    await row(rowIndex).locator('.bit').nth(cellIndex).click();
  };
  // 9 = 00001001: bit3 (cell index 8-1-3=4) and bit0 (cell index 7).
  await setBit(0, 4);
  await setBit(0, 7);
  await expect(row(0).locator('.io-value')).toHaveText('9');
  // Row index 8 is BTN_SQRT; row 9 is BTN_EQ.
  await row(8).locator('.bit').first().click();
  await row(9).locator('.bit').first().click();
  await expect(row(10).locator('.io-value')).toHaveText('3');

  // Switching to mod: 9 % 4 = 1. IN_B = 4 (bit2, cell index 5).
  await setBit(1, 5);
  await row(6).locator('.bit').first().click(); // BTN_MOD
  await expect(row(10).locator('.io-value')).toHaveText('1');
});
