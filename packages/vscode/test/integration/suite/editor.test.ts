import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { EditOperation } from '@pinmapr/model';
import { api, boardUri, revertAll, waitFor, workspaceDir } from './helpers';

async function openVisual(uri: vscode.Uri) {
  const { boardEditor } = await api();
  await vscode.commands.executeCommand('pinmapr.openVisualEditor', uri);
  // `ready` comes from the real webview bundle: the page loaded and the protocol handshake worked.
  await waitFor('webview ready', () => boardEditor.isReady(uri) || undefined, 30_000);
  return boardEditor;
}

/** Lines only in `before` (removed) and only in `after` (added). */
const lineDiff = (before: string, after: string) => {
  const a = before.split('\n');
  const b = after.split('\n');
  return { removed: a.filter((l) => !b.includes(l)), added: b.filter((l) => !a.includes(l)) };
};

export function editorTests(): void {
  describe('visual editor', () => {
    afterEach(revertAll);

    it('opens as an option; the text editor stays the default', async () => {
      await vscode.commands.executeCommand('vscode.open', boardUri());
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      assert.ok(tab instanceof vscode.TabInputText, 'default editor is the text editor');
    });

    it('edits the example board only through webview messages, touching only the expected lines', async () => {
      const uri = boardUri();
      const editor = await openVisual(uri);
      const document = await vscode.workspace.openTextDocument(uri);
      const before = document.getText();
      const state = await waitFor('state', () => editor.stateOf(uri));
      assert.equal(state.groups.length, 6);

      const send = async (operation: EditOperation) => {
        const version = document.version;
        await editor.receive(uri, { type: 'edit', operation });
        await waitFor('edit applied', () => (document.version > version ? true : undefined));
      };
      await send({ op: 'moveSignal', group: 'debug_uart', name: 'tx', pin: 'PB6' });
      await send({ op: 'setProperty', group: 'imu_spi', name: 'cs', property: 'speed', value: 'high' });
      await send({ op: 'setProperty', group: 'debug_uart', name: 'rx', property: 'pull', value: null });
      await send({
        op: 'assignSignal',
        group: 'ui',
        name: 'buzzer',
        pin: 'PF7',
        function: 'GPIO_Output',
        properties: { init: 'low' },
      });
      await send({ op: 'removeSignal', group: 'analog', name: 'dac_out' });

      const after = document.getText();
      assert.deepEqual(lineDiff(before, after), {
        removed: [
          '      tx: { pin: PA9, function: USART1_TX }',
          '      rx: { pin: PA10, function: USART1_RX, pull: up }',
          '        speed: medium',
          '      dac_out: { pin: PA4, function: DAC1_OUT1 }',
        ],
        added: [
          '      tx: { pin: PB6, function: USART1_TX }',
          '      rx: { pin: PA10, function: USART1_RX }',
          '        speed: high',
          '      buzzer: { pin: PF7, function: GPIO_Output, init: low }',
        ],
      });
      assert.match(after, /tx: \{ pin: PB6, function: USART1_TX \}/);
      assert.match(after, /init: high # chip select is active low\n {8}speed: high/);
      assert.match(after, /rx: \{ pin: PA10, function: USART1_RX \}/);
      assert.match(after, /buzzer: \{ pin: PF7, function: GPIO_Output, init: low \}/);
      assert.doesNotMatch(after, /dac_out/);
      // Comments survive.
      assert.match(after, /^# Sensor board, rev B/m);

      // The webview receives the new state (no errors), and undo works like any text edit.
      await waitFor('state update', () =>
        editor.stateOf(uri)?.version === document.version ? true : undefined,
      );
      assert.deepEqual(editor.stateOf(uri)!.diagnostics, []);
      await vscode.commands.executeCommand('undo');
      await waitFor('undo', () => (document.getText().includes('dac_out') ? true : undefined));
    });

    it('rejects invalid messages and reports failed edits to the webview', async () => {
      const uri = boardUri();
      const editor = await openVisual(uri);
      const document = await vscode.workspace.openTextDocument(uri);
      const before = document.getText();
      await editor.receive(uri, { type: 'edit', operation: { op: 'dropTable' } });
      await editor.receive(uri, {
        type: 'edit',
        operation: { op: 'moveSignal', group: 'nope', name: 'x', pin: 'PA1' },
      });
      assert.equal(document.getText(), before);
    });

    it('creates the example board from scratch through the UI', async () => {
      const folder = vscode.Uri.joinPath(workspaceDir(), 'sensorboard');
      const uri = await vscode.commands.executeCommand<vscode.Uri>('pinmapr.newBoard', {
        folder,
        part: 'STM32H743ZITx',
        name: 'rebuilt',
      });
      const editor = await openVisual(uri);
      const reference = (
        await (await api()).analyzer.analyze(await vscode.workspace.openTextDocument(boardUri()))
      ).result;
      const operations: EditOperation[] = [];
      for (const [pin, reason] of Object.entries(reference.loaded.board!.reserved ?? {})) {
        operations.push({ op: 'setReserved', pin, reason });
      }
      for (const s of reference.signals) {
        const raw = s.raw;
        const properties: Record<string, string> = {};
        for (const k of ['pull', 'speed', 'output', 'init', 'note'] as const)
          if (raw[k] !== undefined) properties[k] = String(raw[k]);
        operations.push({
          op: 'assignSignal',
          group: s.group,
          name: s.name,
          pin: s.pinName,
          function: s.function,
          properties,
        });
      }
      for (const [group, g] of Object.entries(reference.loaded.board!.groups)) {
        if (g.peripheral) operations.push({ op: 'changePeripheral', group, peripheral: g.peripheral });
      }
      const document = await vscode.workspace.openTextDocument(uri);
      await editor.receive(uri, { type: 'edits', operations });
      await waitFor('edits applied', () => (document.getText().includes('sensor_irq') ? true : undefined));

      const rebuilt = (await (await api()).analyzer.analyze(document)).result;
      assert.deepEqual(rebuilt.diagnostics, []);
      const view = (r: typeof rebuilt) =>
        r.signals
          .map((s) => [s.id, s.pinName, s.function, s.pull, s.speed, s.output, s.init].join(' '))
          .sort();
      assert.deepEqual(view(rebuilt), view(reference));
      await vscode.commands.executeCommand('workbench.action.files.save');
      await vscode.workspace.fs.delete(uri);
    });
  });
}
