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

  it('package view: Ctrl+wheel zooms at the cursor, the wheel and the background drag pan, tabs keep the zoom', async () => {
    const page = await open();
    await page.getByRole('tab', { name: /Package/ }).click();
    const svg = page.locator('svg.package');
    const viewBox = async () => (await svg.getAttribute('viewBox'))!.split(' ').map(Number);
    const level = () => page.locator('.zoom .level').textContent();
    const [, , w0] = await viewBox();
    expect(await level()).toBe('100%');

    // A plain wheel at 100% does not zoom.
    const box = (await svg.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25);
    await page.mouse.wheel(0, -200);
    expect(await level()).toBe('100%');

    // Ctrl+wheel zooms in around the cursor (top-left quarter stays in view).
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -400);
    await page.keyboard.up('Control');
    const [x1, y1, w1] = await viewBox();
    expect(w1!).toBeLessThan(w0! / 1.5);
    expect(x1!).toBeLessThan(w0! * 0.25);
    expect(y1!).toBeLessThan(w0! * 0.25);

    // The wheel pans when zoomed in.
    await page.mouse.wheel(0, 300);
    expect((await viewBox())[1]).toBeGreaterThan(y1!);

    // Dragging the background pans.
    const [x2] = await viewBox();
    const bodyCentre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(bodyCentre.x, bodyCentre.y);
    await page.mouse.down();
    await page.mouse.move(bodyCentre.x - 200, bodyCentre.y, { steps: 4 });
    await page.mouse.up();
    expect((await viewBox())[0]).toBeGreaterThan(x2!);
    expect((await posted(page)).filter((m) => (m as { type: string }).type === 'edit')).toEqual([]);

    // Switching tabs keeps the zoom; Fit and the keyboard work.
    const zoomed = await level();
    await page.getByRole('tab', { name: /Signals/ }).click();
    await page.getByRole('tab', { name: /Package/ }).click();
    expect(await level()).toBe(zoomed);
    await page.getByRole('button', { name: 'Fit' }).click();
    expect(await level()).toBe('100%');
    await svg.focus();
    await page.keyboard.press('+');
    expect(await level()).toBe('150%');
    await page.getByRole('button', { name: 'Zoom out' }).click();
    expect(await level()).toBe('100%');
  });

  it('package view: drag still moves a signal when zoomed in; the selection shows possible pins', async () => {
    const page = await open();
    await page.locator('tr', { hasText: 'USART1_TX' }).first().click();
    await page.getByRole('tab', { name: /Package/ }).click();
    expect(await page.locator('g.pin.candidate[data-pin="PB6"]').count()).toBe(1);
    expect(await page.locator('g.pin.candidate[data-pin="PA0"]').count()).toBe(0);
    // Zoom in at the top-right corner: PA9 (right side) and PB6 (top) both stay in view.
    const box = (await page.locator('svg.package').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -250);
    await page.keyboard.up('Control');
    expect(await page.locator('.zoom .level').textContent()).not.toBe('100%');
    const center = async (pin: string) => {
      const r = (await page.locator(`g.pin[data-pin="${pin}"] rect`).first().boundingBox())!;
      expect(r.x).toBeGreaterThan(box.x);
      expect(r.x + r.width).toBeLessThan(box.x + box.width);
      expect(r.y).toBeGreaterThan(box.y);
      expect(r.y + r.height).toBeLessThan(box.y + box.height);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const a = await center('PA9');
    const b = await center('PB6');
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 5 });
    await page.mouse.up();
    expect((await posted(page)).at(-1)).toEqual({
      type: 'edit',
      operation: { op: 'moveSignal', group: 'debug_uart', name: 'tx', pin: 'PB6' },
    });
  });

  it('package view: a free pin shows what it can do; assign a function there or reserve it', async () => {
    const page = await open();
    await page.getByRole('tab', { name: /Package/ }).click();
    await page.locator('g.pin[data-pin="PA0"] rect').click();
    const card = page.getByRole('region', { name: 'Pin PA0' });
    await card.waitFor();
    expect(await card.textContent()).toContain('free');
    await card.getByRole('button', { name: /^USART2_CTS/ }).click();
    await page.getByText('Assign USART2_CTS to PA0').click();
    expect((await posted(page)).at(-1)).toMatchObject({
      type: 'edit',
      operation: { op: 'assignSignal', pin: 'PA0', function: 'USART2_CTS', group: 'usart2', name: 'cts' },
    });

    await card.getByLabel('Reserve reason').locator('input').fill('test point');
    await card.getByText('Reserve', { exact: true }).click();
    expect((await posted(page)).at(-1)).toEqual({
      type: 'edit',
      operation: { op: 'setReserved', pin: 'PA0', reason: 'test point' },
    });
    // Clicking an assigned pin selects its signal instead.
    await page.locator('g.pin[data-pin="PA9"] rect').click();
    expect(await page.getByRole('region', { name: 'Pin PA0' }).count()).toBe(0);
  });
});
