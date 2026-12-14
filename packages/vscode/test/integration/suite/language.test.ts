import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { api, boardUri, openBoard, pinmaprDiagnostics, positionOf, revertAll, waitFor } from './helpers';

export function languageTests(): void {
  describe('language features', () => {
    before(async () => {
      await api();
    });
    afterEach(revertAll);

    it('reports no diagnostics for the example board and an error after an edit', async () => {
      const editor = await openBoard();
      await waitFor('analysis', async () => (await (await api()).analyzer.analyze(editor.document)).result);
      assert.deepEqual(pinmaprDiagnostics(boardUri()), []);

      const text = editor.document.getText().replace('tx: { pin: PA9,', 'tx: { pin: PA10,');
      await openBoard(text);
      const diagnostics = await waitFor('diagnostics', () => {
        const d = pinmaprDiagnostics(boardUri());
        return d.length ? d : undefined;
      });
      const codes = diagnostics.map((d) => d.code).sort();
      assert.deepEqual(codes, ['pin-conflict', 'pin-conflict', 'signal-unavailable']);
      const unavailable = diagnostics.find((d) => d.code === 'signal-unavailable')!;
      assert.equal(unavailable.severity, vscode.DiagnosticSeverity.Error);
      assert.equal(editor.document.getText(unavailable.range), 'USART1_TX');
    });

    it('completes pins with their status, preferring pins that offer the function', async () => {
      const editor = await openBoard();
      const position = positionOf(editor.document, 'tx: { pin: |PA9');
      const list = await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        boardUri(),
        position,
      );
      const items = list.items
        .filter((i) => i.detail !== undefined)
        .sort((a, b) => a.sortText!.localeCompare(b.sortText!));
      const labels = items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
      assert.deepEqual(labels.slice(0, 3), ['PB14', 'PA9', 'PB6']);
      assert.equal(items.find((i) => i.label === 'PA10')?.detail, 'no USART1_TX · used by debug_uart.rx');
    });

    it('completes functions of the pin', async () => {
      const editor = await openBoard();
      const position = positionOf(editor.document, 'function: |USART1_TX');
      const list = await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        boardUri(),
        position,
      );
      const tx = list.items.find((i) => i.label === 'USART1_TX');
      assert.equal(tx?.detail, 'AF7');
    });

    it('Ctrl+Space where a key goes: missing keys of a half-typed signal and its peripheral', async () => {
      const editor = await openBoard();
      const text = editor.document.getText();
      // A half-typed key in a flow map: the YAML does not parse while typing.
      await openBoard(
        text.replace(
          'rx: { pin: PA10, function: USART1_RX, pull: up }',
          'rx: { pin: PA10, function: USART1_RX, pull: up, sp }',
        ),
      );
      const list = await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        boardUri(),
        positionOf(editor.document, 'pull: up, sp| }'),
      );
      const speed = list.items.find((i) => i.label === 'speed')!;
      assert.equal(speed.kind, vscode.CompletionItemKind.Property);
      assert.equal((speed.insertText as vscode.SnippetString).value, 'speed: ');
      assert.equal(speed.command?.command, 'editor.action.triggerSuggest');
      // New signals of the group's peripheral (USART1), each on a free pin.
      await openBoard(
        text.replace(
          '      tx: { pin: PA9, function: USART1_TX }\n',
          '      tx: { pin: PA9, function: USART1_TX }\n      ct\n',
        ),
      );
      const signals = await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        boardUri(),
        positionOf(editor.document, '      ct|\n'),
      );
      const cts = signals.items.find((i) => i.label === 'cts');
      assert.match(String(cts?.insertText), /^cts: \{ pin: P[A-Z]\d+, function: USART1_CTS \}$/);
    });

    it('shows pin details on hover', async () => {
      const editor = await openBoard();
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider',
        boardUri(),
        positionOf(editor.document, 'pin: PA1|0'),
      );
      const text = hovers
        .flatMap((h) => h.contents.map((c) => (c as vscode.MarkdownString).value))
        .join('\n');
      assert.match(text, /\*\*PA10\*\* · LQFP144 position 102/);
    });

    it('quick fixes: move to a free pin, add init, ignore with reason', async () => {
      const original = (await vscode.workspace.openTextDocument(boardUri())).getText();
      const broken = original
        .replace('tx: { pin: PA9,', 'tx: { pin: PA10,')
        .replace(
          'led_status: { pin: PE1, function: GPIO_Output, init: low }',
          'led_status: { pin: PE1, function: GPIO_Output }',
        );
      const editor = await openBoard(broken);
      const diagnostics = await waitFor('diagnostics', () => {
        const d = pinmaprDiagnostics(boardUri());
        return d.some((x) => x.code === 'output-init-missing') ? d : undefined;
      });

      const actionsAt = (code: string) =>
        vscode.commands.executeCommand<vscode.CodeAction[]>(
          'vscode.executeCodeActionProvider',
          boardUri(),
          diagnostics.find((d) => d.code === code)!.range,
          vscode.CodeActionKind.QuickFix.value,
        );

      const init = (await actionsAt('output-init-missing')).filter((a) => a.title.startsWith('Add init'));
      assert.deepEqual(
        init.map((a) => a.title),
        ['Add init: low to ui.led_status', 'Add init: high to ui.led_status'],
      );
      await vscode.workspace.applyEdit(init[0]!.edit!);

      const moves = (await actionsAt('signal-unavailable')).filter((a) => a.title.startsWith('Move'));
      assert.ok(moves[0]?.isPreferred);
      const toPa9 = moves.find((a) => a.title === 'Move debug_uart.tx to PA9 (free)');
      assert.ok(toPa9, moves.map((a) => a.title).join(', '));
      await vscode.workspace.applyEdit(toPa9.edit!);
      assert.equal(editor.document.getText(), original);

      await waitFor('clean board', () => (pinmaprDiagnostics(boardUri()).length === 0 ? true : undefined));

      // Ignore: a conflict on purpose, suppressed with a reason placeholder.
      const conflict = original.replace(
        'rx: { pin: PA10, function: USART1_RX, pull: up }',
        'rx: { pin: PA10, function: USART1_RX, pull: up }\n      tx_alt: { pin: PA9, function: USART1_TX }',
      );
      await openBoard(conflict);
      const conflicts = await waitFor('conflict', () => {
        const d = pinmaprDiagnostics(boardUri()).filter((x) => x.code === 'pin-conflict');
        return d.length === 2 ? d : undefined;
      });
      const ignore = (
        await vscode.commands.executeCommand<vscode.CodeAction[]>(
          'vscode.executeCodeActionProvider',
          boardUri(),
          conflicts[0]!.range,
          vscode.CodeActionKind.QuickFix.value,
        )
      ).find((a) => a.title.startsWith('Ignore pin-conflict'));
      assert.ok(ignore);
      await vscode.workspace.applyEdit(ignore.edit!);
      await waitFor('one conflict left', () =>
        pinmaprDiagnostics(boardUri()).filter((x) => x.code === 'pin-conflict').length === 1
          ? true
          : undefined,
      );
    });
  });
}
