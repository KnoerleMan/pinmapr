// The built webview in headless Chromium (Playwright) with simulated host messages: real clicks,
// keyboard input and drags, checking the operations the webview posts to the extension host.
// Needs `pnpm --filter @pinmapr/webview build` and `playwright install chromium-headless-shell`.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { exampleMessages, startHarness } from '../scripts/harness';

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
    expect(await page.locator('tr.signal').count()).toBe(16);
    expect(await page.locator('tr.group-row').count()).toBe(6);
  });

  it('filters and sorts', async () => {
    const page = await open();
    await page.locator('vscode-textfield').first().locator('input').fill('gpio_output');
    await expect.poll(() => page.locator('tr.signal').count()).toBe(3);
    await page.locator('vscode-textfield').first().locator('input').fill('');
    await page.getByTitle('Sort by Pin').click();
    const firstPin = await page.locator('tr.signal').first().locator('td').nth(3).textContent();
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

  const lastEdit = async (page: Page) =>
    (await posted(page)).filter((m) => (m as { type: string }).type !== 'ready').at(-1);

  it('whole peripheral: SPI2 proposes three free pins close together and assigns them in one step', async () => {
    const page = await open();
    await page.getByRole('tab', { name: /Package/ }).click();
    await page.getByLabel('Function search').locator('input').fill('spi2');
    await page.getByRole('button', { name: 'Assign whole SPI2' }).click();
    const card = page.getByRole('region', { name: 'Assign SPI2' });
    await card.waitFor();
    // The plan is shown in the package view.
    await expect.poll(() => page.locator('g.pin.planned').count()).toBe(3);
    await card.getByText('Assign 3 signals').click();
    const m = (await lastEdit(page)) as { type: string; operations: Record<string, unknown>[] };
    expect(m.type).toBe('edits');
    expect(m.operations[0]).toEqual({ op: 'addGroup', group: 'spi2', peripheral: 'SPI2' });
    const assigns = m.operations.slice(1);
    expect(assigns.map((o) => [o['op'], o['group'], o['name'], o['function']])).toEqual([
      ['assignSignal', 'spi2', 'miso', 'SPI2_MISO'],
      ['assignSignal', 'spi2', 'mosi', 'SPI2_MOSI'],
      ['assignSignal', 'spi2', 'sck', 'SPI2_SCK'],
    ]);
    expect(new Set(assigns.map((o) => o['pin'])).size).toBe(3);
    expect(await page.locator('g.pin.planned').count()).toBe(0);
  });

  it('groups: add, rename, note, remove (with confirmation) and add a signal into a group', async () => {
    const page = await open();
    await page.getByText('Add group').click();
    await page.getByLabel('New group name').locator('input').fill('motor');
    await page.getByText('Create', { exact: true }).click();
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'addGroup', group: 'motor', peripheral: null },
    });

    await page.getByLabel('Rename imu_spi').click();
    const field = page.getByLabel('Group name').locator('input');
    await field.fill('imu');
    await field.press('Enter');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'renameGroup', group: 'imu_spi', to: 'imu' },
    });

    await page.getByLabel('Add note to can').click();
    const note = page.getByLabel('Group note').locator('input');
    await note.fill('Transceiver U9');
    await note.press('Enter');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'setGroupNote', group: 'can', note: 'Transceiver U9' },
    });

    const before = (await posted(page)).length;
    await page.getByLabel('Remove group can').click();
    expect((await posted(page)).length).toBe(before);
    await page.getByText('Remove 2 signals?').click();
    expect(await lastEdit(page)).toEqual({ type: 'edit', operation: { op: 'removeGroup', group: 'can' } });

    // "Add signal" on a group without a peripheral assigns into that group.
    await page.getByLabel('Add signal to ui').click();
    await page.getByLabel('Function search').locator('input').fill('GPIO_Output');
    await page.getByRole('button', { name: 'GPIO_Output', exact: true }).click();
    await page.getByText('Assign', { exact: true }).first().click();
    expect(await page.getByLabel('Group').locator('input').inputValue()).toBe('ui');
  });

  it('collapses groups; arrow keys move the selection; the inspector renames a signal', async () => {
    const page = await open();
    await page.getByLabel('Collapse debug_uart').click();
    expect(await page.locator('tr.signal').count()).toBe(14);
    await page.getByLabel('Expand debug_uart').click();
    await page.locator('tr.signal', { hasText: 'USART1_TX' }).click();
    await page.keyboard.press('ArrowDown');
    await expect
      .poll(() => page.locator('tr.signal.selected').getAttribute('data-signal'))
      .toBe('debug_uart.rx');
    const inspector = page.getByRole('region', { name: 'Signal debug_uart.rx' });
    const name = inspector.getByLabel('Signal name').locator('input');
    await name.fill('tx');
    expect(await inspector.getByText('Another signal of the group has this name.').count()).toBe(1);
    // Enter applies the name (an invalid one is never sent).
    await name.fill('rxd');
    await name.press('Enter');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'renameSignal', group: 'debug_uart', name: 'rx', to: 'rxd' },
    });
  });

  it('inspector: ignore a problem with a reason, and stop ignoring', async () => {
    const page = await open();
    const fs = await import('node:fs');
    const path = await import('node:path');
    const text = fs
      .readFileSync(
        path.join(
          import.meta.dirname,
          '..',
          '..',
          '..',
          'examples',
          'sensorboard',
          'sensorboard.pinmap.yaml',
        ),
        'utf8',
      )
      .replace('rx: { pin: PA10', 'rx: { pin: PA9')
      .replace(
        'led_status: { pin: PE1, function: GPIO_Output, init: low }',
        'led_status: { pin: PE1, function: GPIO_Output, init: low, ignore: { pin-conflict: test } }',
      );
    await page.evaluate((ms) => {
      for (const m of ms) (window as unknown as { __send: (m: unknown) => void }).__send(m);
    }, exampleMessages(text));
    await page.locator('tr.signal', { hasText: 'USART1_RX' }).click();
    const inspector = page.getByRole('region', { name: 'Signal debug_uart.rx' });
    await inspector.getByText('Ignore with reason…').first().click();
    await inspector.getByLabel('Reason for ignoring pin-conflict').locator('input').fill('shared on purpose');
    await inspector.getByText('Ignore', { exact: true }).click();
    const m = (await lastEdit(page)) as { operation: Record<string, unknown> };
    expect(m.operation).toMatchObject({
      op: 'setIgnore',
      group: 'debug_uart',
      name: 'rx',
      reason: 'shared on purpose',
    });

    await page.locator('tr.signal', { hasText: 'led_status' }).click();
    await page.getByLabel('Stop ignoring pin-conflict').click();
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'setIgnore', group: 'ui', name: 'led_status', rule: 'pin-conflict', reason: null },
    });
  });

  it('package view: arrow keys walk the pins, Enter selects, the info line describes the pin', async () => {
    const page = await open();
    await page.getByRole('tab', { name: /Package/ }).click();
    await page.locator('svg.package').focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => page.locator('g.pin.focused').getAttribute('data-pin')).toBe('PE2');
    expect(await page.locator('p.info').textContent()).toContain('PE2 · pin 1 · used by ui.led_error');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.getByRole('region', { name: 'Signal ui.led_error' }).count()).toBe(1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.getByRole('region', { name: 'Pin PE4' }).waitFor();
    await page.keyboard.press('Escape');
    expect(await page.getByRole('region', { name: 'Pin PE4' }).count()).toBe(0);
  });

  it('package view: find dims the other pins; Enter selects a single match', async () => {
    const page = await open();
    await page.getByRole('tab', { name: /Package/ }).click();
    const find = page.getByLabel('Find pins').locator('input');
    await find.fill('usart1 tx');
    await expect.poll(() => page.locator('g.pin.found').count()).toBe(3);
    await find.fill('debug_uart.rx');
    await find.press('Enter');
    await page.getByRole('region', { name: 'Signal debug_uart.rx' }).waitFor();
    await find.press('Escape');
    await expect.poll(() => page.locator('g.pin.unfound').count()).toBe(0);
  });

  it('an empty board offers starter peripherals that open the whole-peripheral assign', async () => {
    const page = await open();
    const fs = await import('node:fs');
    const path = await import('node:path');
    const text = fs
      .readFileSync(
        path.join(
          import.meta.dirname,
          '..',
          '..',
          '..',
          'examples',
          'sensorboard',
          'sensorboard.pinmap.yaml',
        ),
        'utf8',
      )
      .replace(/\ngroups:\n[\s\S]*$/, '\ngroups: {}\n');
    await page.evaluate((ms) => {
      for (const m of ms) (window as unknown as { __send: (m: unknown) => void }).__send(m);
    }, exampleMessages(text));
    const start = page.getByRole('region', { name: 'Get started' });
    await start.waitFor();
    expect(await page.locator('table').count()).toBe(0);
    await start.getByText('USART1').click();
    await page.getByRole('region', { name: 'Assign USART1' }).getByText('Assign 2 signals').click();
    const m = (await lastEdit(page)) as { operations: Record<string, unknown>[] };
    expect(m.operations.map((o) => [o['op'], o['group'], o['name'] ?? null])).toEqual([
      ['addGroup', 'usart1', null],
      ['assignSignal', 'usart1', 'rx'],
      ['assignSignal', 'usart1', 'tx'],
    ]);
  });

  /**
   * Set a vscode-single-select's value and fire its `change` the way VSCode Elements do: without
   * bubbling (a delegated `onchange` handler would never see it).
   */
  const choose = (page: Page, label: string, v: string) =>
    page.getByLabel(label, { exact: true }).evaluate((el, v) => {
      (el as HTMLSelectElement).value = v;
      el.dispatchEvent(new Event('change'));
    }, v);

  /** Pick an option of a vscode-single-select with real clicks (the list lives in its shadow DOM). */
  async function pick(select: ReturnType<Page['locator']>, option: string) {
    await select.click();
    await select.getByRole('option', { name: option, exact: true }).click();
  }

  it('inspector moves a signal to another group and keeps it selected', async () => {
    const page = await open();
    await page.locator('tr.signal', { hasText: 'PE3' }).click();
    await choose(page, 'Group', 'imu_spi');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'moveSignalToGroup', group: 'ui', name: 'sensor_irq', to: 'imu_spi' },
    });
  });

  it('board defaults: choosing a value sets it, the built-in entry removes it', async () => {
    const page = await open();
    await page.getByText('Defaults', { exact: true }).click();
    await page.getByRole('form', { name: 'Board defaults' }).waitFor();
    await choose(page, 'Default speed', 'high');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'setDefault', property: 'speed', value: 'high' },
    });
    await choose(page, 'Default output', '');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'setDefault', property: 'output', value: null },
    });
  });

  it('inspector edits a signal with real clicks: lists apply on selection, text on Enter', async () => {
    const page = await open();
    await page.locator('tr.signal', { hasText: 'led_status' }).click();
    const inspector = page.getByRole('region', { name: 'Signal ui.led_status' });
    await pick(inspector.getByLabel('Pull', { exact: true }), 'up');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'setProperty', group: 'ui', name: 'led_status', property: 'pull', value: 'up' },
    });
    await pick(inspector.getByLabel('Init', { exact: true }), 'high');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: { op: 'setProperty', group: 'ui', name: 'led_status', property: 'init', value: 'high' },
    });
    const note = inspector.getByLabel('Note', { exact: true }).locator('input');
    await note.fill('Green, active high');
    await note.press('Enter');
    expect(await lastEdit(page)).toEqual({
      type: 'edit',
      operation: {
        op: 'setProperty',
        group: 'ui',
        name: 'led_status',
        property: 'note',
        value: 'Green, active high',
      },
    });
    // Escape restores the field; nothing is sent.
    const before = (await posted(page)).length;
    await note.fill('typo');
    await note.press('Escape');
    await page.locator('tr.signal', { hasText: 'led_error' }).click();
    expect((await posted(page)).length).toBe(before);
  });

  it('header: unsaved indicator with Save, code preview and underlined tabs', async () => {
    const page = await open();
    expect(await page.getByText('Unsaved').count()).toBe(0);
    await page.evaluate(() =>
      (window as unknown as { __send: (m: unknown) => void }).__send({ type: 'dirty', dirty: true }),
    );
    await page.getByText('Unsaved').waitFor();
    await page.getByRole('button', { name: 'Save' }).click();
    expect(await lastEdit(page)).toEqual({ type: 'command', command: 'save' });
    await page.getByLabel('Show code preview').click();
    expect(await lastEdit(page)).toEqual({ type: 'command', command: 'showCodePreview' });
    // Arrow keys switch the tabs.
    await page.getByRole('tab', { name: /Signals/ }).focus();
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(() => page.getByRole('tab', { name: /Package/ }).getAttribute('aria-selected'))
      .toBe('true');
  });

  it('assigning one function of a peripheral offers to configure the rest, keeping the chosen pin', async () => {
    const page = await open();
    await page.getByRole('tab', { name: /Package/ }).click();
    await page.locator('g.pin[data-pin="PB13"] rect').click();
    const card = page.getByRole('region', { name: 'Pin PB13' });
    await card.getByRole('button', { name: /^SPI2_SCK/ }).click();
    await page.getByText('Configure all of SPI2…').click();
    const assign = page.getByRole('region', { name: 'Assign SPI2' });
    await assign.waitFor();
    expect(
      await assign.getByLabel('Pin for SPI2_SCK').evaluate((el) => (el as HTMLSelectElement).value),
    ).toBe('PB13');
    await assign.getByText('Assign 3 signals').click();
    const m = (await lastEdit(page)) as { operations: Record<string, unknown>[] };
    expect(m.operations.find((o) => o['function'] === 'SPI2_SCK')).toMatchObject({ pin: 'PB13' });

    // A single assign is followed by the same offer.
    await page.getByLabel('Function search').locator('input').fill('usart2 tx');
    await page.getByRole('button', { name: 'USART2_TX' }).click();
    await page.getByText('Assign', { exact: true }).first().click();
    await page.getByText(/^Assign USART2_TX to /).click();
    const offer = page.getByRole('region', { name: 'Complete USART2' });
    expect(await offer.textContent()).toContain('RX');
    await offer.getByText('Configure the rest of USART2…').click();
    await page.getByRole('region', { name: 'Assign USART2' }).waitFor();
  });
});
