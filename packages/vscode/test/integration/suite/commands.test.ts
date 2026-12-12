import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { api, revertAll, workspaceDir } from './helpers';

export function commandTests(): void {
  describe('commands', () => {
    before(async () => {
      await api();
    });
    afterEach(revertAll);

    it('PinmapR: Validate checks every board in the workspace', async () => {
      const summary = await vscode.commands.executeCommand<{ boards: number; errors: number }>(
        'pinmapr.validate',
      );
      assert.deepEqual(summary, { boards: 1, errors: 0, warnings: 0 });
    });

    it('PinmapR: Generate reproduces the committed generated files', async () => {
      const board = vscode.Uri.joinPath(workspaceDir(), 'sensorboard', 'sensorboard.pinmap.yaml');
      const summary = await vscode.commands.executeCommand<{ written: string[]; unchanged: string[] }>(
        'pinmapr.generate',
        board,
      );
      assert.deepEqual(summary.written, []);
      assert.equal(summary.unchanged.length, 3);
    });

    it('PinmapR: New Board vendors nothing new for a vendored device and writes a valid board', async () => {
      const folder = vscode.Uri.joinPath(workspaceDir(), 'sensorboard');
      const uri = await vscode.commands.executeCommand<vscode.Uri>('pinmapr.newBoard', {
        folder,
        part: 'STM32H743ZITx',
        name: 'second',
      });
      assert.ok(uri);
      const document = await vscode.workspace.openTextDocument(uri);
      const analysis = await (await api()).analyzer.analyze(document);
      assert.deepEqual(analysis.result.diagnostics, []);
      assert.match(document.getText(), /pack: stm32h7@2026\.12\.0/);
      await vscode.workspace.fs.delete(uri);
    });

    it('PinmapR: New Board vendors a device from pinmapr.dataPath', async () => {
      const folder = vscode.Uri.joinPath(workspaceDir(), 'sensorboard');
      const uri = await vscode.commands.executeCommand<vscode.Uri>('pinmapr.newBoard', {
        folder,
        part: 'STM32H743VITx',
        name: 'third',
      });
      assert.ok(uri);
      const device = vscode.Uri.joinPath(folder, '.pinmapr', 'devices', 'STM32H743VITx.json');
      await vscode.workspace.fs.stat(device);
      const analysis = await (await api()).analyzer.analyze(await vscode.workspace.openTextDocument(uri));
      assert.deepEqual(analysis.result.diagnostics, []);
      await vscode.workspace.fs.delete(uri);
      await vscode.workspace.fs.delete(device);
    });
  });
}
