import * as vscode from 'vscode';
import { parse } from 'yaml';
import {
  devicePath,
  validateBoard,
  type Diagnostic as CoreDiagnostic,
  type ValidationResult,
} from '@pinmapr/core';
import { findProjectRoot, readText } from './files';

export const BOARD_PATTERN = '**/*.pinmap.yaml';
export const BOARD_SELECTOR: vscode.DocumentSelector = { pattern: BOARD_PATTERN };
export const isBoard = (uri: vscode.Uri) => uri.path.endsWith('.pinmap.yaml');

const BOARD_FILE = '<board>';
const CONFIG_FILE = 'pinmapr.config.yaml';

export interface Analysis {
  uri: vscode.Uri;
  version: number;
  text: string;
  root: vscode.Uri;
  deviceText: string | undefined;
  result: ValidationResult;
}

function partOf(text: string): string | undefined {
  try {
    const part = (parse(text) as { device?: { part?: unknown } } | null)?.device?.part;
    return typeof part === 'string' && /^[A-Za-z0-9_.-]+$/.test(part) ? part : undefined;
  } catch {
    return undefined;
  }
}

/** Validates boards with `core` and publishes the diagnostics. One cached result per document version. */
export class Analyzer implements vscode.Disposable {
  readonly collection = vscode.languages.createDiagnosticCollection('pinmapr');
  private readonly cache = new Map<string, { version: number; analysis: Promise<Analysis> }>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly changed = new vscode.EventEmitter<Analysis>();
  /** Fires after a board was analyzed and its diagnostics published. */
  readonly onDidAnalyze = this.changed.event;

  constructor(private readonly debounceMs = 250) {}

  async analyze(document: vscode.TextDocument): Promise<Analysis> {
    const key = document.uri.toString();
    const cached = this.cache.get(key);
    if (cached && cached.version === document.version) return cached.analysis;
    const analysis = this.run(document);
    this.cache.set(key, { version: document.version, analysis });
    return analysis;
  }

  private async run(document: vscode.TextDocument): Promise<Analysis> {
    const version = document.version;
    const analysis = await this.analyzeText(document, document.getText());
    if (document.version === version && !document.isClosed) this.publish(document, analysis);
    return analysis;
  }

  /** Validate `text` as the content of `document` (not cached, nothing published). */
  async analyzeText(document: vscode.TextDocument, text: string): Promise<Analysis> {
    const version = document.version;
    const root = await findProjectRoot(document.uri);
    const part = partOf(text);
    const deviceText = part ? await readText(vscode.Uri.joinPath(root, devicePath(part))) : undefined;
    const configText = await readText(vscode.Uri.joinPath(root, CONFIG_FILE));
    const result = validateBoard({
      boardText: text,
      boardFile: BOARD_FILE,
      deviceText,
      configText,
      configFile: CONFIG_FILE,
    });
    return { uri: document.uri, version, text, root, deviceText, result };
  }

  private publish(document: vscode.TextDocument, analysis: Analysis): void {
    const configUri = vscode.Uri.joinPath(analysis.root, CONFIG_FILE);
    const own: vscode.Diagnostic[] = [];
    const config: vscode.Diagnostic[] = [];
    for (const d of analysis.result.diagnostics) {
      if (d.file === BOARD_FILE) own.push(toVscode(d, document));
      else config.push(toVscode(d));
    }
    this.collection.set(document.uri, own);
    if (config.length) this.collection.set(configUri, config);
    this.changed.fire(analysis);
  }

  /** Analyze now (on open) or after a pause in typing (on change). */
  schedule(document: vscode.TextDocument, immediate = false): void {
    if (!isBoard(document.uri)) return;
    const key = document.uri.toString();
    clearTimeout(this.timers.get(key));
    if (immediate) {
      void this.analyze(document);
      return;
    }
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        void this.analyze(document);
      }, this.debounceMs),
    );
  }

  /** Device files or the rule config changed: re-check every open board. */
  invalidateAll(): void {
    this.cache.clear();
    for (const d of vscode.workspace.textDocuments) this.schedule(d, true);
  }

  forget(document: vscode.TextDocument): void {
    const key = document.uri.toString();
    this.cache.delete(key);
    clearTimeout(this.timers.get(key));
    this.collection.delete(document.uri);
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.collection.dispose();
    this.changed.dispose();
  }
}

const SEVERITY: Record<CoreDiagnostic['severity'], vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
};

export function toRange(d: CoreDiagnostic, document?: vscode.TextDocument): vscode.Range {
  if (document)
    return new vscode.Range(
      document.positionAt(d.range.start.offset),
      document.positionAt(d.range.end.offset),
    );
  return new vscode.Range(
    d.range.start.line - 1,
    d.range.start.column - 1,
    d.range.end.line - 1,
    d.range.end.column - 1,
  );
}

function toVscode(d: CoreDiagnostic, document?: vscode.TextDocument): vscode.Diagnostic {
  const out = new vscode.Diagnostic(toRange(d, document), d.message, SEVERITY[d.severity]);
  out.source = 'pinmapr';
  out.code = d.rule;
  return out;
}

/** The core diagnostic behind a VS Code diagnostic (same rule and range). */
export function coreDiagnostic(
  analysis: Analysis,
  document: vscode.TextDocument,
  d: vscode.Diagnostic,
): CoreDiagnostic | undefined {
  return analysis.result.diagnostics.find(
    (c) =>
      c.file === BOARD_FILE &&
      c.rule === d.code &&
      toRange(c, document).isEqual(d.range) &&
      c.message === d.message,
  );
}
