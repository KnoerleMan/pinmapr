import * as vscode from 'vscode';
import type { TextEdit } from '@pinmapr/core';
import { coreDiagnostic, type Analyzer } from './analysis';
import { completions, hover, quickFixes, type CompletionEntry } from './language';

const KIND: Record<CompletionEntry['kind'], vscode.CompletionItemKind> = {
  pin: vscode.CompletionItemKind.Value,
  function: vscode.CompletionItemKind.Function,
  value: vscode.CompletionItemKind.EnumMember,
  peripheral: vscode.CompletionItemKind.Module,
};

const range = (document: vscode.TextDocument, start: number, end: number) =>
  new vscode.Range(document.positionAt(start), document.positionAt(end));

export function toWorkspaceEdit(
  document: vscode.TextDocument,
  edits: readonly TextEdit[],
): vscode.WorkspaceEdit {
  const edit = new vscode.WorkspaceEdit();
  for (const e of edits) edit.replace(document.uri, range(document, e.offset, e.offset + e.length), e.text);
  return edit;
}

export class CompletionProvider implements vscode.CompletionItemProvider {
  constructor(private readonly analyzer: Analyzer) {}

  async provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): Promise<vscode.CompletionItem[]> {
    const analysis = await this.analyzer.analyze(document);
    return completions(analysis.text, document.offsetAt(position), analysis.result).map((e) => {
      const item = new vscode.CompletionItem(e.label, KIND[e.kind]);
      item.detail = e.detail;
      if (e.documentation) item.documentation = e.documentation;
      item.sortText = e.sortText;
      item.range = range(document, e.start, e.end);
      // Keep the editor's own fuzzy filtering, but on the label only.
      item.filterText = e.label;
      return item;
    });
  }
}

export class HoverProvider implements vscode.HoverProvider {
  constructor(private readonly analyzer: Analyzer) {}

  async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): Promise<vscode.Hover | undefined> {
    const analysis = await this.analyzer.analyze(document);
    const h = hover(analysis.text, document.offsetAt(position), analysis.result);
    if (!h) return undefined;
    return new vscode.Hover(new vscode.MarkdownString(h.markdown), range(document, h.start, h.end));
  }
}

export class CodeActionProvider implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];

  constructor(private readonly analyzer: Analyzer) {}

  async provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): Promise<vscode.CodeAction[]> {
    const analysis = await this.analyzer.analyze(document);
    if (analysis.version !== document.version) return [];
    const actions: vscode.CodeAction[] = [];
    for (const d of context.diagnostics) {
      if (d.source !== 'pinmapr') continue;
      const core = coreDiagnostic(analysis, document, d);
      if (!core) continue;
      for (const fix of quickFixes(analysis.text, core, analysis.result)) {
        const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
        action.edit = toWorkspaceEdit(document, fix.edits);
        action.diagnostics = [d];
        action.isPreferred = fix.preferred ?? false;
        actions.push(action);
      }
    }
    return actions;
  }
}
