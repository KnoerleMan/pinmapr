import * as vscode from 'vscode';
import type { TextEdit } from '@pinmapr/core';
import { coreDiagnostic, type Analyzer } from './analysis';
import { completions, hover, keyContext, quickFixes, type CompletionEntry } from './language';

const KIND: Record<CompletionEntry['kind'], vscode.CompletionItemKind> = {
  pin: vscode.CompletionItemKind.Value,
  function: vscode.CompletionItemKind.Function,
  value: vscode.CompletionItemKind.EnumMember,
  peripheral: vscode.CompletionItemKind.Module,
  property: vscode.CompletionItemKind.Property,
  snippet: vscode.CompletionItemKind.Snippet,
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
    _token?: vscode.CancellationToken,
    context?: vscode.CompletionContext,
  ): Promise<vscode.CompletionItem[]> {
    const analysis = await this.analyzer.analyze(document);
    const offset = document.offsetAt(position);
    let result = analysis.result;
    // A half-typed key breaks the YAML; check the board without it to know groups, pins and device.
    const keys = keyContext(analysis.text, offset);
    if (keys && !result.loaded.board) {
      const text = analysis.text.slice(0, keys.start) + analysis.text.slice(keys.end);
      result = (await this.analyzer.analyzeText(document, text)).result;
    }
    return completions(analysis.text, offset, result, context?.triggerCharacter).map((e) => {
      const item = new vscode.CompletionItem(e.label, KIND[e.kind]);
      item.detail = e.detail;
      if (e.documentation) item.documentation = new vscode.MarkdownString(e.documentation);
      item.sortText = e.sortText;
      item.range = range(document, e.start, e.end);
      if (e.insertText !== undefined)
        item.insertText = e.snippet ? new vscode.SnippetString(e.insertText) : e.insertText;
      if (e.retrigger) item.command = { command: 'editor.action.triggerSuggest', title: 'Suggest' };
      // Keep the editor's own fuzzy filtering on the label; templates match whatever is typed.
      item.filterText =
        e.kind === 'snippet' && e.label.startsWith('new ')
          ? document.getText(item.range as vscode.Range)
          : e.label;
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
