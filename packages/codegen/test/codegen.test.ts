import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateBoard } from '@pinmapr/core';
import { fixtures, repoRoot } from '../../../test/helpers/golden';
import {
  BUILTIN_TEMPLATES,
  buildContext,
  ContextError,
  templateHashInputs,
  filters,
  parseCodegenConfig,
  CodegenConfigError,
  renderTemplate,
  TemplateError,
  templateDefaults,
} from '../src/index';

const exampleDir = join(repoRoot, 'examples', 'sensorboard');
const boardText = readFileSync(join(exampleDir, 'sensorboard.pinmap.yaml'), 'utf8');
const deviceText = readFileSync(join(exampleDir, '.pinmapr', 'devices', 'STM32H743ZITx.json'), 'utf8');

function context(text = boardText, extra: Record<string, string> = {}) {
  const result = validateBoard({ boardText: text, boardFile: 'sensorboard.pinmap.yaml', deviceText });
  return buildContext({
    result,
    boardFile: 'sensorboard.pinmap.yaml',
    boardText: text,
    deviceText,
    extraInputs: extra,
  });
}

/** The same inputs as `pinmapr generate` uses for a built-in template without options. */
function renderBuiltin(name: string, text = boardText): string {
  const source = BUILTIN_TEMPLATES[name]!;
  const ctx = context(text, templateHashInputs(source));
  return renderTemplate(source, ctx);
}

describe('filters', () => {
  it.each([
    ['pascal', 'debug_uart.tx', 'DebugUartTx'],
    ['pascal', 'very-high', 'VeryHigh'],
    ['pascal', 'push-pull', 'PushPull'],
    ['snake', 'DebugUart.tx', 'debug_uart_tx'],
    ['snake', 'very-high', 'very_high'],
    ['upper', 'pa9', 'PA9'],
  ] as const)('%s(%s) = %s', (name, input, expected) => {
    expect(filters[name](input)).toBe(expected);
  });

  it('hex and pad', () => {
    expect(filters.hex(9, 2)).toBe('0x09');
    expect(filters.hex(255)).toBe('0xFF');
    expect(() => filters.hex(-1)).toThrow(TemplateError);
    expect(filters.pad('ab', 4)).toBe('ab  ');
    expect(filters.pad('ab', 4, 'right')).toBe('  ab');
  });
});

describe('engine', () => {
  const ctx = context();

  it('rejects undefined variables and unknown filters', () => {
    expect(() => renderTemplate('{{ board.nope }}', ctx)).toThrow(TemplateError);
    expect(() => renderTemplate('{{ board.name | shout }}', ctx)).toThrow(TemplateError);
  });

  it('merges declared option defaults with user options', () => {
    const src =
      '{%- comment -%}pinmapr-options: {"a": 1, "b": "x"}{%- endcomment -%}{{ options.a }}-{{ options.b }}';
    expect(templateDefaults(src)).toEqual({ a: 1, b: 'x' });
    expect(renderTemplate(src, ctx)).toBe('1-x\n');
    expect(renderTemplate(src, ctx, { b: 'y' })).toBe('1-y\n');
  });

  it('refuses boards with errors', () => {
    const result = validateBoard({
      boardText: boardText.replace('pin: PA9', 'pin: PA10'),
      boardFile: 'b',
      deviceText,
    });
    expect(() => buildContext({ result, boardFile: 'b', boardText, deviceText })).toThrow(ContextError);
  });

  it('hash changes with every input and ignores line endings', () => {
    const base = context().hash;
    expect(context(boardText.replace('Example board', 'Example')).hash).not.toBe(base);
    expect(context(boardText, { template: 'x' }).hash).not.toBe(base);
    expect(context(boardText.replace(/\n/g, '\r\n')).hash).toBe(base);
  });
});

describe('built-in templates', () => {
  // The committed example outputs are the golden files (they are also checked by `generate --check`).
  it.each([
    ['cpp-header', 'generated/pins.hpp'],
    ['c-defines', 'generated/pins.h'],
    ['markdown-pinout', 'generated/pinout.md'],
  ])('%s matches %s', (name, file) => {
    expect(renderBuiltin(name)).toBe(readFileSync(join(exampleDir, file), 'utf8'));
  });

  const gxx = spawnSync('g++', ['--version']).status === 0;
  it.runIf(gxx)('cpp-header compiles against the stub MCAL (g++ -std=c++20 -fsyntax-only)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pinmapr-gxx-'));
    try {
      // Every mode at least once: alternate, output, input, exti, analog (GPIO and additional), system.
      const extended = boardText.replace(
        '      sensor_irq: { pin: PE3, function: GPIO_EXTI, pull: up }',
        '      sensor_irq: { pin: PE3, function: GPIO_EXTI, pull: up }\n      spare: { pin: PF11, function: GPIO_Analog }\n      osc: { pin: PC14, function: RCC_OSC32_IN }',
      );
      writeFileSync(join(dir, 'pins.hpp'), renderBuiltin('cpp-header', extended));
      writeFileSync(
        join(dir, 'main.cpp'),
        '#include "pins.hpp"\nint main() { board::pins::UiLedStatus led{}; (void)led; }\n',
      );
      const r = spawnSync(
        'g++',
        [
          '-std=c++20',
          '-fsyntax-only',
          '-Wall',
          '-Wextra',
          '-Werror',
          '-I',
          join(fixtures, 'mcal', 'include'),
          join(dir, 'main.cpp'),
        ],
        { encoding: 'utf8' },
      );
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.runIf(gxx)('c-defines is valid C', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pinmapr-gcc-'));
    try {
      writeFileSync(join(dir, 'pins.h'), renderBuiltin('c-defines'));
      writeFileSync(
        join(dir, 'main.c'),
        '#include "pins.h"\nint main(void) { return DEBUG_UART_TX_AF == 7U ? 0 : 1; }\n',
      );
      const r = spawnSync('gcc', ['-std=c11', '-fsyntax-only', '-Wall', '-Werror', join(dir, 'main.c')], {
        encoding: 'utf8',
      });
      expect(r.stderr).toBe('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('codegen config', () => {
  it('parses the example', () => {
    const cfg = parseCodegenConfig(readFileSync(join(exampleDir, 'pinmapr.codegen.yaml'), 'utf8'));
    expect(cfg.generators.map((g) => g.template)).toEqual(['cpp-header', 'c-defines', 'markdown-pinout']);
  });

  it('needs exactly one of template and command', () => {
    expect(() => parseCodegenConfig('board: b\ngenerators:\n  - output: x\n')).toThrow(CodegenConfigError);
    expect(() =>
      parseCodegenConfig('board: b\ngenerators:\n  - { output: x, template: t, command: c }\n'),
    ).toThrow(/exactly one/);
  });
});
