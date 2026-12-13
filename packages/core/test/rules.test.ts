import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtures } from '../../../test/helpers/golden';
import { integrityOf, validateBoard, type Diagnostic } from '../src/index';

const deviceText = readFileSync(join(fixtures, 'devices', 'TESTMCU.json'), 'utf8');
const integrity = integrityOf(deviceText);

function board(groups: string, extra = ''): string {
  return `schema: pinmapr/board-1
board:
  name: test
device:
  part: TESTMCU
  pack: test@2026.01.0
  integrity: ${integrity}
${extra}groups:
${groups}`;
}

function run(text: string, opts: { device?: string | null; config?: string } = {}) {
  return validateBoard({
    boardText: text,
    boardFile: 'test.pinmap.yaml',
    deviceText: opts.device === null ? undefined : (opts.device ?? deviceText),
    configText: opts.config,
  });
}
const rules = (diags: Diagnostic[]) => diags.map((d) => d.rule);
const at = (d: Diagnostic | undefined) => d && `${d.range.start.line}:${d.range.start.column}`;

const uart = `  uart:
    peripheral: USART1
    signals:
      tx: { pin: PA9, function: USART1_TX }
      rx: { pin: PA10, function: USART1_RX }
`;

describe('validateBoard', () => {
  it('accepts a valid board', () => {
    expect(run(board(uart)).diagnostics).toEqual([]);
  });

  it('reports YAML syntax errors', () => {
    expect(rules(run('a: [1, 2\nb: c').diagnostics)).toContain('yaml-syntax');
  });

  it('reports schema errors with field ranges and readable messages', () => {
    const r = run(
      board(`  g:\n    signals:\n      s: { pin: PA0, function: GPIO_Input, pull: sideways, colour: red }\n`),
    );
    const msgs = r.diagnostics.filter((d) => d.rule === 'schema');
    expect(msgs.map((d) => d.message)).toEqual([
      "Invalid value for 'pull': expected one of none, up, down.",
      "Unknown field 'colour'.",
    ]);
    expect(at(msgs[0])).toBe('11:50');
    expect(at(msgs[1])).toBe('11:60');
  });

  it('keeps checking the rest of the board when one signal is broken', () => {
    const r = run(
      board(`  g:\n    signals:\n      a: { pin: PA0 }\n      b: { pin: PZ0, function: GPIO_Input }\n`),
    );
    expect(rules(r.diagnostics)).toEqual(['schema', 'pin-unknown']);
  });

  it('device-missing', () => {
    expect(rules(run(board(uart), { device: null }).diagnostics)).toEqual(['device-missing']);
    expect(run(board(uart), { device: '{' }).diagnostics[0]?.message).toMatch(/invalid JSON/);
  });

  it('pack-integrity', () => {
    const r = run(board(uart), { device: deviceText + ' ' });
    expect(rules(r.diagnostics)).toEqual(['pack-integrity']);
    const noIntegrity = run(board(uart).replace(/ {2}integrity: .*\n/, ''));
    expect(noIntegrity.diagnostics[0]).toMatchObject({ rule: 'pack-integrity', data: { integrity } });
  });

  it('pack-integrity ignores CRLF line endings of the device file', () => {
    expect(run(board(uart), { device: deviceText.replace(/\n/g, '\r\n') }).diagnostics).toEqual([]);
  });

  it('pin-unknown', () => {
    const r = run(board(`  g:\n    signals:\n      s: { pin: PZ9, function: GPIO_Input }\n`));
    expect(r.diagnostics).toMatchObject([
      { rule: 'pin-unknown', message: 'Pin PZ9 does not exist on TESTMCU (LQFP8).' },
    ]);
    expect(at(r.diagnostics[0])).toBe('11:17');
  });

  it('pin-conflict', () => {
    const r = run(
      board(
        `  g:\n    signals:\n      a: { pin: PA0, function: GPIO_Input }\n      b: { pin: PA0, function: GPIO_Analog }\n`,
      ),
    );
    expect(r.diagnostics.map((d) => d.message)).toEqual([
      'PA0 is also used by g.b.',
      'PA0 is also used by g.a.',
    ]);
  });

  it('signal-unavailable suggests free pins first', () => {
    const r = run(
      board(
        `  g:\n    signals:\n      a: { pin: PA0, function: USART1_TX }\n      b: { pin: PA9, function: GPIO_Input }\n`,
      ),
    );
    expect(r.diagnostics).toMatchObject([
      {
        rule: 'signal-unavailable',
        message: 'USART1_TX is not available on PA0. Available on: PB2, PA9 (free: PB2).',
        data: { suggestions: ['PB2', 'PA9'] },
      },
    ]);
  });

  it('signal-unavailable for unknown functions and non-GPIO pins', () => {
    const r = run(
      board(
        `  g:\n    signals:\n      a: { pin: PA0, function: FOO_BAR }\n      b: { pin: VDD, function: GPIO_Input }\n`,
      ),
    );
    expect(r.diagnostics.map((d) => d.message)).toEqual([
      'FOO_BAR does not exist on TESTMCU.',
      'VDD is a power pin and cannot be used for GPIO_Input.',
    ]);
  });

  it('peripheral-split and peripheral-incomplete', () => {
    const r = run(
      board(
        `  uart:\n    peripheral: USART1\n    signals:\n      tx: { pin: PA9, function: USART1_TX }\n      rx: { pin: PA1, function: USART2_RX }\n  i2c:\n    peripheral: I2C1\n    signals:\n      scl: { pin: PA10, function: I2C1_SDA, output: open-drain }\n`,
      ),
    );
    expect(r.diagnostics.map((d) => [d.rule, d.message])).toEqual([
      ['peripheral-split', 'uart.rx uses USART2, but group uart declares USART1.'],
      ['peripheral-incomplete', 'I2C1 needs SCL (group i2c).'],
    ]);
  });

  it('peripheral-unknown', () => {
    const r = run(
      board(`  g:\n    peripheral: USART9\n    signals:\n      a: { pin: PA0, function: GPIO_Input }\n`),
    );
    expect(rules(r.diagnostics)).toEqual(['peripheral-unknown']);
  });

  it('reserved-used and reserved pins that do not exist', () => {
    const r = run(
      board(
        `  g:\n    signals:\n      a: { pin: PA0, function: GPIO_Input }\n`,
        'reserved:\n  PA0: test point\n  PQ1: nope\n',
      ),
    );
    expect(r.diagnostics.map((d) => [d.rule, d.message])).toEqual([
      ['pin-unknown', 'Reserved pin PQ1 does not exist on TESTMCU (LQFP8).'],
      ['reserved-used', 'PA0 is reserved: test point.'],
    ]);
  });

  it('system-pin', () => {
    const r = run(
      board(
        `  g:\n    signals:\n      a: { pin: PA13, function: GPIO_Input }\n      b: { pin: PA13, function: DEBUG_JTMS-SWDIO }\n`,
      ),
    );
    expect(r.diagnostics.filter((d) => d.rule === 'system-pin').map((d) => d.message)).toEqual([
      'PA13 is JTMS/SWDIO after reset; using it for GPIO_Input disables that function.',
    ]);
  });

  it('not-5v-tolerant', () => {
    const r = run(
      board(
        `  g:\n    signals:\n      a: { pin: PA0, function: GPIO_Input, fiveVolt: true }\n      b: { pin: PA1, function: GPIO_Input, fiveVolt: true }\n`,
      ),
    );
    expect(r.diagnostics).toMatchObject([
      { rule: 'not-5v-tolerant', message: 'PA0 (TT_a) is not 5 V tolerant.' },
    ]);
  });

  it('output-init-missing cannot be configured away but can be ignored per signal', () => {
    const text = board(`  g:\n    signals:\n      led: { pin: PA0, function: GPIO_Output }\n`);
    expect(rules(run(text).diagnostics)).toEqual(['output-init-missing']);
    const configured = run(text, { config: 'rules:\n  output-init-missing: off\n' });
    expect(rules(configured.diagnostics)).toEqual(['schema', 'output-init-missing']);
    const ignored = run(
      board(
        `  g:\n    signals:\n      led:\n        pin: PA0\n        function: GPIO_Output\n        ignore:\n          output-init-missing: set by bootloader\n`,
      ),
    );
    expect(ignored.diagnostics).toEqual([]);
    expect(rules(ignored.suppressed)).toEqual(['output-init-missing']);
  });

  it('i2c-push-pull: explicit or from defaults; open-drain passes', () => {
    const i2c = (props: string) =>
      board(
        `  i2c:\n    signals:\n      scl: { pin: PB8, function: I2C1_SCL${props} }\n      sda: { pin: PB9, function: FMPI2C1_SDA, output: open-drain }\n`,
      );
    const pushPull = (text: string) => run(text).diagnostics.filter((d) => d.rule === 'i2c-push-pull');
    const fromDefault = pushPull(i2c(''));
    expect(fromDefault.map((d) => [d.signal, d.severity, at(d)])).toEqual([['i2c.scl', 'warning', '11:7']]);
    expect(fromDefault[0]!.message).toBe(
      'i2c.scl is an I2C line but defaults to push-pull; use output: open-drain.',
    );
    const explicit = pushPull(i2c(', output: push-pull'));
    expect(explicit.map((d) => [d.signal, at(d)])).toEqual([['i2c.scl', '11:52']]);
    expect(pushPull(i2c(', output: open-drain'))).toEqual([]);
    expect(pushPull(board(`  g:\n    signals:\n      tx: { pin: PA9, function: USART1_TX }\n`))).toEqual([]);
  });

  it('naming', () => {
    const r = run(
      board(
        `  Leds:\n    signals:\n      a_b: { pin: PA0, function: GPIO_Input }\n  leds_a:\n    signals:\n      b: { pin: PA1, function: GPIO_Input }\n`,
      ),
    );
    expect(r.diagnostics.map((d) => d.message)).toEqual([
      "Group name 'Leds' does not match ^[a-z][a-z0-9_]*$.",
      'leds_a.b and Leds.a_b produce the same identifier in generated code.',
    ]);
    const custom = run(board(`  Leds:\n    signals:\n      A: { pin: PA0, function: GPIO_Input }\n`), {
      config: "naming:\n  group: '^[A-Z]'\n  signal: '^[A-Z]'\n",
    });
    expect(custom.diagnostics).toEqual([]);
  });

  it('todo and ignore-invalid', () => {
    const r = run(
      board(
        `  g:\n    signals:\n      a: { pin: TODO, function: TODO, ignore: { no-such-rule: because } }\n`,
      ),
    );
    expect(rules(r.diagnostics)).toEqual(['todo', 'todo', 'ignore-invalid']);
    expect(r.diagnostics.every((d) => d.severity === 'warning')).toBe(true);
  });

  it('severities are configurable', () => {
    const text = board(
      `  g:\n    signals:\n      a: { pin: PA0, function: GPIO_Input }\n      b: { pin: PA0, function: GPIO_Analog }\n`,
    );
    const r = run(text, { config: 'rules:\n  pin-conflict: warning\n' });
    expect(r.diagnostics.map((d) => d.severity)).toEqual(['warning', 'warning']);
    expect(run(text, { config: 'rules:\n  pin-conflict: off\n' }).diagnostics).toEqual([]);
  });

  it('resolves effective electrical settings from defaults', () => {
    const r = run(
      board(uart.replace('USART1_RX }', 'USART1_RX, pull: up }'), 'defaults:\n  speed: high\n  pull: down\n'),
    );
    expect(r.signals.map((s) => [s.id, s.af, s.pull, s.speed, s.output])).toEqual([
      ['uart.tx', 7, 'down', 'high', 'push-pull'],
      ['uart.rx', 7, 'up', 'high', 'push-pull'],
    ]);
  });
});
