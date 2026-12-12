// The built webview in headless Chromium (Playwright) with simulated host messages: real clicks,
// keyboard input and drags, checking the operations the webview posts to the extension host.
// Needs `pnpm --filter @pinmapr/webview build` and `playwright install chromium-headless-shell`.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { startHarness } from '../scripts/harness';

const built = existsSync(join(import.meta.dirname, '..', 'dist', 'main.js'));
const browserOk = await chromium.launch().then(
  async (b) => (await b.close(), true),
  () => false,
);
if (process.env['CI'] && (!built || !browserOk)) {
  throw new Error('CI: the webview browser tests need the webview build and the Playwright Chromium.');
}

describe.runIf(built && browserOk)('board editor webview in a browser', () => {
  let browser: Browser;
  let close: () => void;
  let url: string;

  beforeAll(async () => {
    const h = await startHarness();
    url = h.url;
    close = () => h.server.close();
    browser = await chromium.launch();
  });
  afterAll(async () => {
    await browser?.close();
    close?.();
  });

  async function open(): Promise<Page> {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector('table tbody tr');
    expect(errors).toEqual([]);
    return page;
  }
  const posted = (page: Page) => page.evaluate(() => (window as unknown as { __posted: unknown[] }).__posted);

  it('handshakes and renders all signals grouped', async () => {
    const page = await open();
    expect((await posted(page))[0]).toEqual({ type: 'ready', protocol: 1 });
    expect(await page.locator('tbody tr:not(.group-row)').count()).toBe(16);
    expect(await page.locator('tr.group-row').count()).toBe(6);
  });

  it('filters and sorts', async () => {
    const page = await open();
    await page.locator('vscode-textfield').first().locator('input').fill('gpio_output');
    await expect.poll(() => page.locator('tbody tr:not(.group-row)').count()).toBe(3);
    await page.locator('vscode-textfield').first().locator('input').fill('');
    await page.getByTitle('Sort by Pin').click();
    const firstPin = await page.locator('tbody tr').first().locator('td').nth(3).textContent();
    expect(firstPin?.trim()).toBe('PA4');
    expect(await page.locator('tr.group-row').count()).toBe(0);
  });

  it('removes a signal from its row', async () => {
    const page = await open();
    await page.getByRole('button', { name: 'Remove analog.dac_out' }).click();
    expect((await posted(page)).at(-1)).toEqual({
      type: 'edit',
      operation: { op: 'removeSignal', group: 'analog', name: 'dac_out' },
    });
  });

  it('search: assigns a new signal with suggested names', async () => {
    const page = await open();
    await page.getByLabel('Function search').locator('input').fill('usart2 tx');
    await page.getByRole('button', { name: 'USART2_TX' }).click();
    await page.getByText('Assign', { exact: true }).first().click();
    await page.getByText(/^Assign USART2_TX to /).click();
    const last = (await posted(page)).at(-1) as { operation: Record<string, unknown> };
    expect(last.operation).toMatchObject({
      op: 'assignSignal',
      group: 'usart2',
      name: 'tx',
      function: 'USART2_TX',
    });
  });

  it('search: with a signal selected, moves it', async () => {
    const page = await open();
    await page.locator('tr', { hasText: 'SPI1_SCK' }).first().click();
    await page.getByText('Move here').first().click();
    const last = (await posted(page)).at(-1) as { operation: Record<string, unknown> };
    expect(last.operation).toEqual({ op: 'moveSignal', group: 'imu_spi', name: 'sck', pin: 'PG11' });
  });

  it('package view: every rendered label is centred on its pin', async () => {
    const page = await open();
    await page.getByRole('tab', { name: /Package/ }).click();
    await page.waitForSelector('g.pin text.label');
    const offsets = await page.evaluate(() =>
      [...document.querySelectorAll('g.pin')].flatMap((g) => {
        const pin = g.querySelector('rect')!.getBoundingClientRect();
        const label = g.querySelector('text.label')?.getBoundingClientRect();
        if (!label) return [];
        // Labels left/right of the body are horizontal: compare vertical centres, else horizontal.
        const horizontal = label.width > label.height;
        const off = horizontal
          ? label.top + label.height / 2 - (pin.top + pin.height / 2)
          : label.left + label.width / 2 - (pin.left + pin.width / 2);
        return [{ pin: g.getAttribute('data-pin'), off: Math.round(off * 10) / 10 }];
      }),
    );
    expect(offsets).toHaveLength(144);
    expect(offsets.filter((o) => Math.abs(o.off) > 1.5)).toEqual([]);
  });

  it('package view: drag a signal to a valid pin; invalid targets are ignored', async () => {
    const page = await open();
    await page.getByRole('tab', { name: /Package/ }).click();
    const center = async (pin: string) => {
      // The pin shape itself: the group's box also contains the rotated label.
      const b = (await page.locator(`g.pin[data-pin="${pin}"] rect`).first().boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const drag = async (from: string, to: string) => {
      const a = await center(from);
      const b = await center(to);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 5 });
      await page.mouse.up();
    };
    const before = (await posted(page)).length;
    await drag('PA9', 'PA0'); // PA0 has no USART1_TX
    expect((await posted(page)).length).toBe(before);
    await drag('PA9', 'PB6');
    expect((await posted(page)).at(-1)).toEqual({
      type: 'edit',
      operation: { op: 'moveSignal', group: 'debug_uart', name: 'tx', pin: 'PB6' },
    });
  });
});
