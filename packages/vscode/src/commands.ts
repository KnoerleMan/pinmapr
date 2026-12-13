import * as vscode from 'vscode';
import { BOARD_PATTERN, isBoard, type Analyzer } from './analysis';

export const VIEW_TYPE = 'pinmapr.boardEditor';

export function output(): vscode.OutputChannel {
  return (outputChannel ??= vscode.window.createOutputChannel('pinmapr'));
}
let outputChannel: vscode.OutputChannel | undefined;

/** The board of the active editor (text or visual), or one picked from the workspace. */
export async function activeBoard(ask = true): Promise<vscode.Uri | undefined> {
  const editorUri = vscode.window.activeTextEditor?.document.uri;
  if (editorUri && isBoard(editorUri)) return editorUri;
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (tab instanceof vscode.TabInputCustom && isBoard(tab.uri)) return tab.uri;
  if (tab instanceof vscode.TabInputText && isBoard(tab.uri)) return tab.uri;
  const boards = await vscode.workspace.findFiles(BOARD_PATTERN, '**/node_modules/**');
  if (boards.length === 1) return boards[0];
  if (!ask) return undefined;
  const pick = await vscode.window.showQuickPick(
    boards.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })),
    { placeHolder: 'Board file' },
  );
  return pick?.uri;
}

export interface ValidateSummary {
  boards: number;
  errors: number;
  warnings: number;
}

export async function validateWorkspace(analyzer: Analyzer): Promise<ValidateSummary> {
  const boards = await vscode.workspace.findFiles(BOARD_PATTERN, '**/node_modules/**');
  const summary = { boards: boards.length, errors: 0, warnings: 0 };
  for (const uri of boards.sort((a, b) => a.path.localeCompare(b.path))) {
    const document = await vscode.workspace.openTextDocument(uri);
    const { result } = await analyzer.analyze(document);
    summary.errors += result.diagnostics.filter((d) => d.severity === 'error').length;
    summary.warnings += result.diagnostics.filter((d) => d.severity === 'warning').length;
  }
  return summary;
}
