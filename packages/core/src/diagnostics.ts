export type DiagnosticSeverity = 'error' | 'warning' | 'info';

/** 1-based line and column, 0-based UTF-16 offset. */
export interface Position {
  line: number;
  column: number;
  offset: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Diagnostic {
  rule: string;
  severity: DiagnosticSeverity;
  message: string;
  /** File the diagnostic belongs to (board file path as given by the caller). */
  file: string;
  range: Range;
  /** Signal id `<group>.<name>` if the diagnostic is about a signal. */
  signal?: string;
  /** Machine-readable extras, e.g. suggested pins for `signal-unavailable`. */
  data?: { suggestions?: string[]; pin?: string; function?: string; [key: string]: unknown };
}

export const SEVERITY_ORDER: Record<DiagnosticSeverity, number> = { error: 0, warning: 1, info: 2 };

export function compareDiagnostics(a: Diagnostic, b: Diagnostic): number {
  return (
    a.file.localeCompare(b.file, 'en') ||
    a.range.start.offset - b.range.start.offset ||
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
    a.rule.localeCompare(b.rule, 'en') ||
    a.message.localeCompare(b.message, 'en')
  );
}

export const hasErrors = (diagnostics: readonly Diagnostic[]) =>
  diagnostics.some((d) => d.severity === 'error');
