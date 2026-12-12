import { RULES, type Diagnostic } from '@pinmapr/core';
import { stableStringify } from '@pinmapr/model';
import { VERSION } from './version';

export type DiagnosticFormat = 'text' | 'json' | 'junit' | 'sarif';
export const DIAGNOSTIC_FORMATS: DiagnosticFormat[] = ['text', 'json', 'junit', 'sarif'];

export interface FileReport {
  file: string;
  diagnostics: Diagnostic[];
  suppressed: number;
}

const count = (reports: FileReport[], severity: Diagnostic['severity']) =>
  reports.reduce((n, r) => n + r.diagnostics.filter((d) => d.severity === severity).length, 0);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function formatText(reports: FileReport[]): string {
  const lines: string[] = [];
  for (const r of reports) {
    for (const d of r.diagnostics) {
      lines.push(
        `${d.file}:${d.range.start.line}:${d.range.start.column}: ${d.severity} [${d.rule}] ${d.message}`,
      );
    }
  }
  const errors = count(reports, 'error');
  const warnings = count(reports, 'warning');
  const suppressed = reports.reduce((n, r) => n + r.suppressed, 0);
  const files = reports.length === 1 ? reports[0]!.file : plural(reports.length, 'file');
  const summary =
    errors + warnings === 0
      ? `${files}: OK`
      : `${files}: ${plural(errors, 'error')}, ${plural(warnings, 'warning')}`;
  lines.push(suppressed ? `${summary} (${suppressed} suppressed by ignore)` : summary);
  return lines.join('\n') + '\n';
}

export function formatJson(reports: FileReport[]): string {
  return stableStringify({
    version: 1,
    errors: count(reports, 'error'),
    warnings: count(reports, 'warning'),
    files: reports.map((r) => ({ file: r.file, suppressed: r.suppressed, diagnostics: r.diagnostics })),
  });
}

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function formatJunit(reports: FileReport[]): string {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const total = reports.reduce(
    (n, r) => n + Math.max(1, r.diagnostics.filter((d) => d.severity === 'error').length),
    0,
  );
  out.push(`<testsuites name="pinmapr validate" tests="${total}" failures="${count(reports, 'error')}">`);
  for (const r of reports) {
    const errors = r.diagnostics.filter((d) => d.severity === 'error');
    out.push(
      `  <testsuite name="${xml(r.file)}" tests="${Math.max(1, errors.length)}" failures="${errors.length}">`,
    );
    if (errors.length === 0) out.push(`    <testcase classname="${xml(r.file)}" name="validate"/>`);
    for (const d of errors) {
      const where = `${d.file}:${d.range.start.line}:${d.range.start.column}`;
      out.push(`    <testcase classname="${xml(r.file)}" name="${xml(`${d.rule} ${where}`)}">`);
      out.push(
        `      <failure type="${xml(d.rule)}" message="${xml(d.message)}">${xml(`${where}: ${d.message}`)}</failure>`,
      );
      out.push('    </testcase>');
    }
    const warnings = r.diagnostics.filter((d) => d.severity !== 'error');
    if (warnings.length) {
      out.push(
        `    <system-out>${xml(warnings.map((d) => `${d.file}:${d.range.start.line}:${d.range.start.column}: ${d.severity} [${d.rule}] ${d.message}`).join('\n'))}</system-out>`,
      );
    }
    out.push('  </testsuite>');
  }
  out.push('</testsuites>');
  return out.join('\n') + '\n';
}

const SARIF_LEVEL = { error: 'error', warning: 'warning', info: 'note' } as const;

export function formatSarif(reports: FileReport[]): string {
  const ruleIndex = new Map(RULES.map((r, i) => [r.id, i]));
  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'pinmapr',
            version: VERSION,
            informationUri: 'https://github.com/KnoerleMan/pinmapr',
            rules: RULES.map((r) => ({
              id: r.id,
              shortDescription: { text: r.description },
              defaultConfiguration: { level: SARIF_LEVEL[r.severity] },
            })),
          },
        },
        results: reports.flatMap((r) =>
          r.diagnostics.map((d) => ({
            ruleId: d.rule,
            ruleIndex: ruleIndex.get(d.rule) ?? -1,
            level: SARIF_LEVEL[d.severity],
            message: { text: d.message },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: d.file },
                  region: {
                    startLine: d.range.start.line,
                    startColumn: d.range.start.column,
                    endLine: d.range.end.line,
                    endColumn: d.range.end.column,
                  },
                },
              },
            ],
          })),
        ),
      },
    ],
  };
  return JSON.stringify(sarif, null, 2) + '\n';
}

export function formatDiagnostics(format: DiagnosticFormat, reports: FileReport[]): string {
  switch (format) {
    case 'text':
      return formatText(reports);
    case 'json':
      return formatJson(reports);
    case 'junit':
      return formatJunit(reports);
    case 'sarif':
      return formatSarif(reports);
  }
}
