// Screenshots of the board editor for the README and the review guide: docs/images/*.png.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { startHarness } from './harness';

const out = join(import.meta.dirname, '..', '..', '..', 'docs', 'images');
mkdirSync(out, { recursive: true });
const { url, server } = await startHarness();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  await page.waitForSelector('table tbody tr');
  await page.screenshot({ path: join(out, 'editor-table.png') });

  // Select a signal: the search shows where else it can go.
  await page.getByText('imu_spi', { exact: false }).first().waitFor();
  await page.locator('tr', { hasText: 'SPI1_SCK' }).first().click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, 'editor-search.png') });

  await page.getByRole('tab', { name: /Package/ }).click();
  await page.waitForSelector('svg g.pin');
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, 'editor-package.png') });

  // Ctrl+wheel zooms at the cursor.
  const box = (await page.locator('svg.package').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.25);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -500);
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(out, 'editor-package-zoom.png') });
  if (errors.length) throw new Error(`errors in the page:\n${errors.join('\n')}`);
  console.log(`wrote ${out}/editor-{table,search,package,package-zoom}.png`);
} finally {
  await browser.close();
  server.close();
}
