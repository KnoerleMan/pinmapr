import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { api, revertAll, waitFor, workspaceDir } from './helpers';

export function commandTests(): void {
  describe('commands', () => {
    before(async () => {
      await api();
    });
    afterEach(revertAll);

    it('pinmapr: Validate checks every board in the workspace', async () => {
      const summary = await vscode.commands.executeCommand<{ boards: number; errors: number }>(
        'pinmapr.validate',
      );
      assert.deepEqual(summary, { boards: 1, errors: 0, warnings: 0 });
    });

    it('pinmapr: Generate reproduces the committed generated files', async () => {
      const board = vscode.Uri.joinPath(workspaceDir(), 'sensorboard', 'sensorboard.pinmap.yaml');
      const summary = await vscode.commands.executeCommand<{ written: string[]; unchanged: string[] }>(
        'pinmapr.generate',
        board,
      );
      assert.deepEqual(summary.written, []);
      assert.equal(summary.unchanged.length, 3);
    });

    it('Generate from the Generated Files view recreates a deleted output folder', async () => {
      const { preview } = await api();
      await vscode.commands.executeCommand('pinmapr.showCodePreview');
      const generated = vscode.Uri.joinPath(workspaceDir(), 'sensorboard', 'generated');
      const backup = vscode.Uri.joinPath(workspaceDir(), 'generated-backup');
      await vscode.workspace.fs.copy(generated, backup, { overwrite: true });
      try {
        await vscode.workspace.fs.delete(generated, { recursive: true });
        await waitFor('missing', () =>
          preview.snapshot().entries.some((e) => e.status === 'missing') ? true : undefined,
        );
        // View title actions pass a tree-view context object, not a URI.
        assert.ok(
          await vscode.commands.executeCommand('pinmapr.generate', { $treeViewId: 'pinmapr.generatedFiles' }),
        );
        const summary = await vscode.commands.executeCommand<{ written: string[] }>(
          'pinmapr.preview.generate',
          { $treeViewId: 'pinmapr.generatedFiles' },
        );
        assert.ok(summary);
        const statuses = preview.snapshot().entries.map((e) => e.status);
        assert.ok(statuses.includes('up to date'), statuses.join(', '));
        assert.ok(!statuses.includes('missing'), statuses.join(', '));
      } finally {
        await vscode.workspace.fs.delete(generated, { recursive: true });
        await vscode.workspace.fs.copy(backup, generated, { overwrite: true });
        await vscode.workspace.fs.delete(backup, { recursive: true });
      }
    });

    it('pinmapr: New Board vendors nothing new for a vendored device and writes a valid board', async () => {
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
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.workspace.fs.delete(uri);
    });

    it('pinmapr: New Board in a fresh project writes a codegen config, so Generate works at once', async () => {
      const folder = vscode.Uri.joinPath(workspaceDir(), 'fresh');
      await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(folder, '.pinmapr'));
      try {
        const uri = await vscode.commands.executeCommand<vscode.Uri>('pinmapr.newBoard', {
          folder,
          part: 'STM32H743ZITx',
          name: 'first',
        });
        assert.ok(uri);
        const config = new TextDecoder().decode(
          await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder, 'pinmapr.codegen.yaml')),
        );
        assert.match(config, /^board: first\.pinmap\.yaml$/m);
        const summary = await vscode.commands.executeCommand<{ written: string[] }>('pinmapr.generate', uri);
        assert.equal(summary.written.length, 3);
        await vscode.workspace.fs.stat(vscode.Uri.joinPath(folder, 'generated', 'pins.hpp'));
      } finally {
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await vscode.workspace.fs.delete(folder, { recursive: true });
      }
    });

    it('pinmapr: New Board vendors a device from pinmapr.dataPath', async () => {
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
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.workspace.fs.delete(uri);
      await vscode.workspace.fs.delete(device);
    });
  });
}
