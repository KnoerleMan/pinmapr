import * as vscode from 'vscode';
import { Analyzer, BOARD_SELECTOR, isBoard } from './analysis';
import { activeBoard, output, validateWorkspace, VIEW_TYPE } from './commands';
import { newBoard, upgradePackCommand } from './pack-commands';
import { PackSources } from './remote';
import { generate } from './generation';
import { Preview } from './preview';
import { BoardEditorProvider } from './editor/provider';
import { CodeActionProvider, CompletionProvider, HoverProvider } from './providers';

/** API returned from `activate`, used by the integration tests. */
export interface PinmaprApi {
  analyzer: Analyzer;
  boardEditor: BoardEditorProvider;
  preview: Preview;
}

export function activate(context: vscode.ExtensionContext): PinmaprApi {
  const analyzer = new Analyzer();
  const subs = context.subscriptions;
  subs.push(analyzer);
  const boardEditor = BoardEditorProvider.register(context, analyzer);
  void vscode.commands.executeCommand('setContext', 'pinmapr.active', true);
  const sources = new PackSources(context.globalStorageUri);
  const preview = new Preview(analyzer);
  preview.register(context);

  subs.push(
    vscode.languages.registerCompletionItemProvider(
      BOARD_SELECTOR,
      new CompletionProvider(analyzer),
      ':',
      ' ',
    ),
    vscode.languages.registerHoverProvider(BOARD_SELECTOR, new HoverProvider(analyzer)),
    vscode.languages.registerCodeActionsProvider(BOARD_SELECTOR, new CodeActionProvider(analyzer), {
      providedCodeActionKinds: CodeActionProvider.kinds,
    }),
  );

  subs.push(
    vscode.workspace.onDidOpenTextDocument((d) => analyzer.schedule(d, true)),
    vscode.workspace.onDidChangeTextDocument((e) => analyzer.schedule(e.document)),
    vscode.workspace.onDidCloseTextDocument((d) => isBoard(d.uri) && analyzer.forget(d)),
  );
  for (const d of vscode.workspace.textDocuments) analyzer.schedule(d, true);

  // Vendored device files and the rule configuration influence every board.
  const watcher = vscode.workspace.createFileSystemWatcher(
    '**/{.pinmapr/devices/*.json,pinmapr.config.yaml}',
  );
  subs.push(
    watcher,
    watcher.onDidChange(() => analyzer.invalidateAll()),
    watcher.onDidCreate(() => analyzer.invalidateAll()),
    watcher.onDidDelete(() => analyzer.invalidateAll()),
  );

  const report = (e: unknown) => {
    const message = e instanceof Error ? e.message : String(e);
    output().appendLine(message);
    void vscode.window.showErrorMessage(`pinmapr: ${message.split('\n')[0]}`);
  };

  const runGenerate = async (board: vscode.Uri) => {
    try {
      // External generator commands are code from the repository: only in trusted workspaces.
      const s = await generate(analyzer, board, vscode.workspace.isTrusted);
      for (const f of s.written) output().appendLine(`wrote     ${f}`);
      for (const f of s.unchanged) output().appendLine(`unchanged ${f}`);
      for (const f of s.skipped)
        output().appendLine(`skipped   ${f} (external command; workspace not trusted)`);
      await preview.refresh();
      void vscode.window.showInformationMessage(
        `pinmapr: ${s.written.length} file(s) written, ${s.unchanged.length} unchanged` +
          (s.skipped.length
            ? `, ${s.skipped.length} external generator(s) skipped (untrusted workspace).`
            : '.'),
      );
      return s;
    } catch (e) {
      report(e);
      return undefined;
    }
  };

  subs.push(
    vscode.commands.registerCommand('pinmapr.validate', async () => {
      try {
        const s = await validateWorkspace(analyzer);
        const text = `pinmapr: ${s.boards} board(s), ${s.errors} error(s), ${s.warnings} warning(s).`;
        if (s.errors) {
          const choice = await vscode.window.showWarningMessage(text, 'Show Problems');
          if (choice) await vscode.commands.executeCommand('workbench.actions.view.problems');
        } else void vscode.window.showInformationMessage(text);
        return s;
      } catch (e) {
        report(e);
        return undefined;
      }
    }),
    vscode.commands.registerCommand('pinmapr.generate', async (arg?: unknown) => {
      const board = uriArg(arg) ?? (await activeBoard());
      return board ? runGenerate(board) : undefined;
    }),
    vscode.commands.registerCommand('pinmapr.preview.generate', async () => {
      // The Generated Files view: generate the project it shows.
      const board = preview.board() ?? (await activeBoard());
      return board ? runGenerate(board) : undefined;
    }),
    vscode.commands.registerCommand('pinmapr.openVisualEditor', async (arg?: unknown) => {
      const board = uriArg(arg) ?? (await activeBoard());
      if (board) await vscode.commands.executeCommand('vscode.openWith', board, VIEW_TYPE);
    }),
    vscode.commands.registerCommand('pinmapr.openTextEditor', async (arg?: unknown) => {
      const board = uriArg(arg) ?? (await activeBoard());
      if (board) await vscode.commands.executeCommand('vscode.openWith', board, 'default');
    }),
    vscode.commands.registerCommand(
      'pinmapr.newBoard',
      async (input?: { folder?: vscode.Uri; part?: string; name?: string }) => {
        try {
          const uri = await newBoard(sources, input);
          if (uri) await vscode.window.showTextDocument(uri);
          return uri;
        } catch (e) {
          report(e);
          return undefined;
        }
      },
    ),
  );
  subs.push(
    vscode.commands.registerCommand('pinmapr.upgradePack', async (options?: { apply?: boolean }) => {
      try {
        return await upgradePackCommand(sources, options);
      } catch (e) {
        report(e);
        return undefined;
      }
    }),
  );
  return { analyzer, boardEditor, preview };
}

/**
 * The URI argument of a command. Menus pass other things too: view title actions pass a
 * tree-view context object, editor title actions may pass `{ groupId }`.
 */
const uriArg = (arg: unknown): vscode.Uri | undefined => (arg instanceof vscode.Uri ? arg : undefined);

export function deactivate(): void {}
