import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { api, openBoard, revertAll, waitFor, workspaceDir } from './helpers';

type Snapshot = Awaited<ReturnType<Awaited<ReturnType<typeof api>>['preview']['snapshot']>>;

export function previewTests(): void {
  describe('code preview', () => {
    afterEach(revertAll);

    it('renders all template generators; they match the committed files', async () => {
      await openBoard();
      const snap = await vscode.commands.executeCommand<Snapshot>('pinmapr.showCodePreview');
      assert.equal(snap.error, undefined);
      assert.deepEqual(
        snap.entries.map((e) => [e.name, e.status]),
        [
          ['generated/pins.hpp', 'up to date'],
          ['generated/pins.h', 'up to date'],
          ['generated/pinout.md', 'up to date'],
        ],
      );
    });

    it('follows unsaved edits live and shows the change in a preview document and a diff', async () => {
      const { preview } = await api();
      const editor = await openBoard();
      await vscode.commands.executeCommand('pinmapr.showCodePreview');
      await openBoard(editor.document.getText().replace('tx: { pin: PA9,', 'tx: { pin: PB6,'));
      await waitFor('out of date', () =>
        preview.snapshot().entries.every((e) => e.status === 'out of date') ? true : undefined,
      );
      const header = vscode.Uri.joinPath(workspaceDir(), 'sensorboard', 'generated', 'pins.hpp');
      const previewUri = vscode.Uri.from({
        scheme: 'pinmapr-preview',
        path: header.path,
        query: header.toString(),
      });
      const document = await vscode.workspace.openTextDocument(previewUri);
      assert.match(document.getText(), /GPIOB, 6/);
      assert.equal(document.languageId, 'cpp');
      // The committed file is untouched.
      assert.doesNotMatch((await vscode.workspace.fs.readFile(header)).toString(), /GPIOB, 6/);
      // Opens the native diff editor (committed ↔ preview).
      await vscode.commands.executeCommand('pinmapr.preview.compare', { uri: header, previewUri });
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      assert.ok(tab instanceof vscode.TabInputTextDiff);
    });

    it('reports a board with errors instead of rendering', async () => {
      const { preview } = await api();
      const editor = await openBoard();
      await vscode.commands.executeCommand('pinmapr.showCodePreview');
      await openBoard(editor.document.getText().replace('tx: { pin: PA9,', 'tx: { pin: PA10,'));
      const error = await waitFor('error', () => preview.snapshot().error);
      assert.match(error, /has 3 error\(s\); nothing generated/);
    });
  });
}
