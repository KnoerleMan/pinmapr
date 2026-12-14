import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdits, validateBoard } from '@pinmapr/core';
import { repoRoot } from '../../../test/helpers/golden';
import {
  completions,
  hover,
  IGNORE_REASON_PLACEHOLDER,
  keyContext,
  locate,
  quickFixes,
} from '../src/language';

const dir = join(repoRoot, 'examples', 'sensorboard');
const boardText = readFileSync(join(dir, 'sensorboard.pinmap.yaml'), 'utf8');
const deviceText = readFileSync(join(dir, '.pinmapr', 'devices', 'STM32H743ZITx.json'), 'utf8');
const validate = (text: string) => validateBoard({ boardText: text, boardFile: 'b.pinmap.yaml', deviceText });

/** The text and the cursor offset at `|` in `marker` (the marker without `|` must occur in the text). */
const at = (text: string, marker: string): [string, number] => {
  const i = text.indexOf(marker.replace('|', ''));
  if (i < 0) throw new Error(`marker ${marker} not found`);
  return [text, i + marker.indexOf('|')];
};

describe('locate', () => {
  it('finds signal fields, group peripherals and reserved pins', () => {
    expect(locate(...at(boardText, 'tx: { pin: PA|9'))).toMatchObject({
      kind: 'pin',
      group: 'debug_uart',
      name: 'tx',
      value: 'PA9',
    });
    expect(locate(...at(boardText, 'pin: PD1|4'))).toMatchObject({
      kind: 'pin',
      group: 'imu_spi',
      name: 'cs',
      value: 'PD14',
    });
    expect(locate(...at(boardText, 'peripheral: USA|RT1'))).toMatchObject({
      kind: 'peripheral',
      group: 'debug_uart',
    });
    expect(locate(...at(boardText, 'PA1|3: SWD'))).toMatchObject({ kind: 'reserved', value: 'PA13' });
    expect(locate(...at(boardText, 'name: sensor|board'))).toBeUndefined();
  });
});

describe('completion', () => {
  it('pins: those offering the function and free come first, with status', () => {
    const [text, offset] = at(boardText, 'tx: { pin: |PA9');
    const items = completions(text, offset, validate(text));
    const sorted = [...items].sort((a, b) => a.sortText.localeCompare(b.sortText));
    expect(sorted.slice(0, 3).map((i) => i.label)).toEqual(['PB14', 'PA9', 'PB6']);
    expect(sorted.find((i) => i.label === 'PA9')).toMatchObject({ detail: 'USART1_TX AF7 · free' });
    expect(items.find((i) => i.label === 'PA10')?.detail).toBe('no USART1_TX · used by debug_uart.rx');
    expect(items.find((i) => i.label === 'PA13')?.detail).toContain('reserved: SWD debug (SWDIO)');
    expect(items.some((i) => i.label === 'VDD')).toBe(false);
    expect(items.at(-1)?.label).toBe('TODO');
  });

  it('functions offered by the current pin, with AF', () => {
    const [text, offset] = at(boardText, 'function: USART1_|TX');
    const items = completions(text, offset, validate(text));
    expect(items.find((i) => i.label === 'USART1_TX')).toMatchObject({ detail: 'AF7', kind: 'function' });
    expect(items.find((i) => i.label === 'GPIO_Output')).toMatchObject({ detail: 'GPIO mode' });
    expect(items.some((i) => i.label === 'SPI1_SCK')).toBe(false);
  });

  it('enumerated values and peripherals', () => {
    const [text, offset] = at(boardText, 'pull: |up }');
    expect(completions(text, offset, validate(text)).map((i) => i.label)).toEqual(['none', 'up', 'down']);
    const [t2, o2] = at(boardText, 'peripheral: |FDCAN1');
    expect(completions(t2, o2, validate(t2)).map((i) => i.label)).toContain('USART2');
  });

  it('works on an empty value while typing a new signal', () => {
    const text = boardText + '      new_led:\n        function: GPIO_Output\n        pin: ';
    const items = completions(text, text.length, validate(text));
    expect(items.length).toBeGreaterThan(100);
    expect(items[0]).toMatchObject({ start: text.length, end: text.length });
  });
});

describe('key completion (Ctrl+Space where a key goes)', () => {
  /** Labels offered at `|` in the text after replacing `find` with `replace` (which contains `|`). */
  const keysAt = (find: string, replace: string) => {
    const marked = boardText.replace(find, replace);
    const offset = marked.indexOf('|');
    const text = marked.replace('|', '');
    // Like the provider: a half-typed key is removed before validating.
    const ctx = keyContext(text, offset);
    const result = validate(ctx ? text.slice(0, ctx.start) + text.slice(ctx.end) : text);
    return completions(text, offset, result);
  };

  it('block signal: the missing keys, required first, with schema docs and value retrigger', () => {
    const items = keysAt('        speed: medium\n', '        speed: medium\n        |\n');
    expect(items.map((i) => i.label)).toEqual(['pull', 'output', 'note', 'fiveVolt', 'ignore']);
    expect(items.find((i) => i.label === 'pull')).toMatchObject({ insertText: 'pull: ', retrigger: true });
    expect(items.find((i) => i.label === 'ignore')?.insertText).toBe('ignore:\n          ');
  });

  it('a half-typed key is replaced; flow maps get `key: ` and see their siblings', () => {
    const items = keysAt(
      'rx: { pin: PA10, function: USART1_RX, pull: up }',
      'rx: { pin: PA10, function: USART1_RX, pull: up, sp| }',
    );
    expect(items.map((i) => i.label)).toEqual(['speed', 'output', 'init', 'note', 'fiveVolt', 'ignore']);
    const ignore = items.find((i) => i.label === 'ignore')!;
    expect(ignore.insertText).toBe('ignore: { $1 }');
    const text = boardText.replace('pull: up }', 'pull: up, sp }');
    expect(text.slice(items[0]!.start, items[0]!.end)).toBe('sp');
  });

  it('init is marked required for a GPIO output without it', () => {
    const items = keysAt(
      'led_status: { pin: PE1, function: GPIO_Output, init: low }',
      'led_status: { pin: PE1, function: GPIO_Output, | }',
    );
    expect(items.find((i) => i.label === 'init')).toMatchObject({
      detail: 'required',
      sortText: expect.stringMatching(/^0/),
    });
  });

  it('signals of a group with a peripheral: its unassigned functions on free pins', () => {
    const items = keysAt(
      '      tx: { pin: PA9, function: USART1_TX }\n',
      '      tx: { pin: PA9, function: USART1_TX }\n      c|\n',
    );
    const cts = items.find((i) => i.label === 'cts')!;
    expect(cts.insertText).toMatch(/^cts: \{ pin: P[A-Z]\d+, function: USART1_CTS \}$/);
    expect(items.some((i) => i.label === 'tx' || i.label === 'rx')).toBe(false);
    expect(items.some((i) => i.label === 'new signal')).toBe(true);
  });

  it('root, group, ignore and reserved levels', () => {
    // Every root key is already there.
    expect(keysAt('\ngroups:\n', '\n|\ngroups:\n').map((i) => i.label)).toEqual([]);
    expect(keysAt('  analog:\n', '  analog:\n    |\n').map((i) => i.label)).toEqual(['peripheral', 'note']);
    const ignore = keysAt(
      'function: GPIO_EXTI, pull: up }',
      'function: GPIO_EXTI, pull: up, ignore: { | } }',
    );
    expect(ignore.map((i) => i.label)).toContain('pin-conflict');
    expect(ignore.map((i) => i.label)).not.toContain('schema');
    const reserved = keysAt('  PH1: HSE crystal\n', '  PH1: HSE crystal\n  |\n').sort((a, b) =>
      a.sortText.localeCompare(b.sortText),
    );
    expect(reserved[0]).toMatchObject({ detail: 'free', insertText: `${reserved[0]!.label}: \${1:reason}` });
    expect(reserved.some((i) => i.label === 'PA13')).toBe(false);
  });

  it('no keys while typing a value, and a typed space in block indentation does not pop them up', () => {
    const [text, offset] = at(boardText, 'pin: PD1|4');
    expect(completions(text, offset, validate(text))[0]?.kind).toBe('pin');
    const t = boardText.replace('  analog:\n', '  analog:\n    \n');
    const o = t.indexOf('  analog:\n') + 14;
    expect(completions(t, o, validate(t), ' ')).toEqual([]);
    expect(completions(t, o, validate(t)).length).toBe(2);
  });
});

describe('hover', () => {
  it('pin details: position, traits, status and signals', () => {
    const h = hover(...at(boardText, 'pin: PA1|0'), validate(boardText))!;
    expect(h.markdown).toContain('**PA10** · LQFP144 position 102');
    expect(h.markdown).toContain('I/O structure FT_u');
    expect(h.markdown).toContain('Status: used by debug\\_uart.rx');
    expect(h.markdown).toContain('| USART1\\_RX | AF7 |');
  });

  it('function: free pins elsewhere', () => {
    const h = hover(...at(boardText, 'function: SPI1_SC|K'), validate(boardText))!;
    expect(h.markdown).toContain('On PA5: AF5 · peripheral SPI1');
    expect(h.markdown).toContain('Other free pins: PG11, PB3');
  });
});

describe('quick fixes', () => {
  const diagnosticsOf = (text: string, rule: string) => {
    const result = validate(text);
    return { result, diagnostic: result.diagnostics.find((d) => d.rule === rule)! };
  };

  it('moves a signal to a free pin that offers the function', () => {
    const text = boardText.replace('tx: { pin: PA9,', 'tx: { pin: PA10,');
    const { result, diagnostic } = diagnosticsOf(text, 'signal-unavailable');
    const fixes = quickFixes(text, diagnostic, result);
    expect(fixes[0]?.preferred).toBe(true);
    const move = fixes.find((f) => f.title === 'Move debug_uart.tx to PA9 (free)')!;
    const fixed = applyEdits(text, move.edits);
    expect(fixed).toBe(boardText);
  });

  it('sets open-drain on an I2C line', () => {
    const text = boardText.replace(
      'scl: { pin: PB8, function: I2C1_SCL, output: open-drain }',
      'scl: { pin: PB8, function: I2C1_SCL }',
    );
    const { result, diagnostic } = diagnosticsOf(text, 'i2c-push-pull');
    const fixes = quickFixes(text, diagnostic, result);
    expect(fixes.map((f) => f.title)).toEqual([
      'Set output: open-drain on sensor_i2c.scl',
      'Ignore i2c-push-pull for sensor_i2c.scl (with reason)',
    ]);
    expect(applyEdits(text, fixes[0]!.edits)).toBe(boardText);
  });

  it('adds a missing init', () => {
    const text = boardText.replace(
      'led_status: { pin: PE1, function: GPIO_Output, init: low }',
      'led_status: { pin: PE1, function: GPIO_Output }',
    );
    const { result, diagnostic } = diagnosticsOf(text, 'output-init-missing');
    const fixes = quickFixes(text, diagnostic, result);
    expect(fixes.map((f) => f.title)).toEqual([
      'Add init: low to ui.led_status',
      'Add init: high to ui.led_status',
    ]);
    expect(applyEdits(text, fixes[0]!.edits)).toBe(boardText);
  });

  it('adds an ignore entry with a reason placeholder, only for rules that can be ignored', () => {
    const conflict = boardText.replace(
      'rx: { pin: PA10, function: USART1_RX, pull: up }',
      'rx: { pin: PA10, function: USART1_RX, pull: up }\n      tx2: { pin: PA9, function: USART1_TX }',
    );
    const d = diagnosticsOf(conflict, 'pin-conflict');
    // Diagnostics that are not about a signal get no fixes.
    expect(quickFixes(conflict, { ...d.diagnostic, signal: undefined }, d.result)).toEqual([]);
    const fixes = quickFixes(conflict, d.diagnostic, d.result);
    const ignore = fixes.find((f) => f.title.startsWith('Ignore'))!;
    expect(ignore.title).toBe(`Ignore pin-conflict for ${d.diagnostic.signal} (with reason)`);
    expect(applyEdits(conflict, ignore.edits)).toContain(
      `ignore: { pin-conflict: "${IGNORE_REASON_PLACEHOLDER}" }`,
    );
    expect(
      validate(applyEdits(conflict, ignore.edits)).diagnostics.filter(
        (x) => x.signal === d.diagnostic.signal && x.rule === 'pin-conflict',
      ),
    ).toEqual([]);
  });
});
