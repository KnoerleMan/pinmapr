import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { PinmaprApi } from '../../../src/extension';

export const workspaceDir = () => vscode.workspace.workspaceFolders![0]!.uri;
export const boardUri = () => vscode.Uri.joinPath(workspaceDir(), 'sensorboard', 'sensorboard.pinmap.yaml');

export async function api(): Promise<PinmaprApi> {
  const ext = vscode.extensions.getExtension<PinmaprApi>('pinmapr.pinmapr-vscode');
  assert.ok(ext, 'extension not found');
  return ext.activate();
}

export async function waitFor<T>(
  what: string,
  fn: () => T | undefined | Promise<T | undefined>,
  timeoutMs = 20_000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value !== undefined && value !== false) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

export const pinmaprDiagnostics = (uri: vscode.Uri) =>
  vscode.languages.getDiagnostics(uri).filter((d) => d.source === 'pinmapr');

/** Open the board in a text editor, replacing its content with `text` (unsaved). */
export async function openBoard(text?: string): Promise<vscode.TextEditor> {
  const document = await vscode.workspace.openTextDocument(boardUri());
  const editor = await vscode.window.showTextDocument(document);
  if (text !== undefined) {
    await editor.edit((e) => e.replace(new vscode.Range(0, 0, document.lineCount, 0), text));
  }
  return editor;
}

/** Revert every unsaved document (in a text editor, so no save prompt can block) and close all editors. */
export async function revertAll(): Promise<void> {
  for (const document of vscode.workspace.textDocuments.filter((d) => d.isDirty)) {
    await vscode.window.showTextDocument(document);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  }
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
}

export const positionOf = (document: vscode.TextDocument, marker: string): vscode.Position => {
  const text = document.getText();
  const i = text.indexOf(marker.replace('|', ''));
  assert.ok(i >= 0, `marker ${marker} not found`);
  return document.positionAt(i + marker.indexOf('|'));
};

/**
 * Wait until the visual editor of `uri` has loaded. VS Code 1.100 sometimes never starts a webview
 * whose origin's service worker is still held by another webview of the same extension ("Found
 * unexpected service worker controller", seen in CI and under load). Closing every editor releases
 * the old worker; the editor is then opened again.
 */
export async function waitForVisualEditor(uri: vscode.Uri): Promise<void> {
  const { boardEditor } = await api();
  const ready = () => boardEditor.isReady(uri) || undefined;
  try {
    await waitFor('webview ready', ready, 15_000);
  } catch {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('vscode.openWith', uri, 'pinmapr.boardEditor');
    await waitFor('webview ready (after reopening)', ready, 30_000);
  }
}

/** Run pinmapr: New Board and wait until the visual editor it opens has loaded. */
export async function newBoardReady(input: {
  folder: vscode.Uri;
  part: string;
  name: string;
}): Promise<vscode.Uri | undefined> {
  const uri = await vscode.commands.executeCommand<vscode.Uri | undefined>('pinmapr.newBoard', input);
  if (uri) {
    try {
      await waitForVisualEditor(uri);
    } catch (e) {
      // Leave nothing behind that later tests would count as a board.
      await closeAndDelete(uri);
      throw e;
    }
  }
  return uri;
}

/** Close every editor, then delete `uris` (ignoring missing files). */
export async function closeAndDelete(...uris: (vscode.Uri | undefined)[]): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  for (const uri of uris)
    if (uri) await vscode.workspace.fs.delete(uri, { recursive: true }).then(undefined, () => undefined);
}
