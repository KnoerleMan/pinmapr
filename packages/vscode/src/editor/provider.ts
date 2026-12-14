import { Value } from '@sinclair/typebox/value';
import * as vscode from 'vscode';
import { editBoard, EditError, type TextEdit } from '@pinmapr/core';
import { PROTOCOL_VERSION, WebviewMessage, type BoardState, type HostMessage } from '@pinmapr/model';
import type { Analysis, Analyzer } from '../analysis';
import { VIEW_TYPE } from '../commands';
import { toWorkspaceEdit } from '../providers';
import { minimalEdit } from './minimal-edit';
import { boardState, deviceView } from './state';

interface Session {
  document: vscode.TextDocument;
  panel: vscode.WebviewPanel;
  post: (message: HostMessage) => void;
  /** Device text last sent, to send the device again only when it changes. */
  deviceText: string | undefined | null;
  ready: boolean;
  lastState: BoardState | undefined;
}

/**
 * The visual board editor. The TextDocument is the only model: the webview renders the state computed
 * from it and sends operations, which are applied as minimal WorkspaceEdits (so undo/redo, save, split
 * view and git work as for any text edit).
 */
export class BoardEditorProvider implements vscode.CustomTextEditorProvider {
  private readonly sessions = new Set<Session>();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly analyzer: Analyzer,
  ) {}

  static register(context: vscode.ExtensionContext, analyzer: Analyzer): BoardEditorProvider {
    const provider = new BoardEditorProvider(context, analyzer);
    context.subscriptions.push(
      vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: true,
      }),
      analyzer.onDidAnalyze((analysis) => provider.update(analysis)),
    );
    return provider;
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');
    panel.webview.options = { enableScripts: true, localResourceRoots: [media] };
    panel.webview.html = this.html(panel.webview, media);
    const session: Session = {
      document,
      panel,
      post: (m) => void panel.webview.postMessage(m),
      deviceText: null,
      ready: false,
      lastState: undefined,
    };
    this.sessions.add(session);
    const subs = [
      panel.webview.onDidReceiveMessage((m: unknown) => this.receive(session, m)),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === document) this.analyzer.schedule(document, true);
      }),
      vscode.workspace.onDidSaveTextDocument((d) => {
        if (d === document && session.ready) session.post({ type: 'dirty', dirty: document.isDirty });
      }),
    ];
    panel.onDidDispose(() => {
      this.sessions.delete(session);
      for (const s of subs) s.dispose();
    });
  }

  /** Handle a message from a webview of `uri` (also used by the integration tests). */
  async receive(sessionOrUri: Session | vscode.Uri, raw: unknown): Promise<void> {
    const session =
      sessionOrUri instanceof vscode.Uri
        ? [...this.sessions].find((s) => s.document.uri.toString() === sessionOrUri.toString())
        : sessionOrUri;
    if (!session) throw new Error(`no visual editor open for ${String(sessionOrUri)}`);
    if (!Value.Check(WebviewMessage, raw)) {
      session.post({ type: 'editFailed', message: 'Invalid message from the editor (ignored).' });
      return;
    }
    const message = raw;
    switch (message.type) {
      case 'ready':
        if (message.protocol !== PROTOCOL_VERSION) {
          session.post({
            type: 'editFailed',
            message: 'Editor and extension versions do not match. Reload the window.',
          });
          return;
        }
        session.ready = true;
        session.deviceText = null;
        await this.update(await this.analyzer.analyze(session.document));
        return;
      case 'edit':
      case 'edits': {
        const operations = message.type === 'edit' ? [message.operation] : message.operations;
        const before = session.document.getText();
        let edits: TextEdit[];
        try {
          if (operations.length === 1) edits = editBoard(before, operations[0]!).edits;
          else {
            let text = before;
            for (const op of operations) text = editBoard(text, op).text;
            edits = minimalEdit(before, text);
          }
        } catch (e) {
          if (e instanceof EditError) {
            session.post({ type: 'editFailed', message: e.message });
            return;
          }
          throw e;
        }
        if (edits.length === 0) return;
        const ok = await vscode.workspace.applyEdit(toWorkspaceEdit(session.document, edits));
        if (!ok) session.post({ type: 'editFailed', message: 'The edit could not be applied.' });
        return;
      }
      case 'command': {
        const uri = session.document.uri;
        if (message.command === 'generate') await vscode.commands.executeCommand('pinmapr.generate', uri);
        else if (message.command === 'showCodePreview')
          await vscode.commands.executeCommand('pinmapr.showCodePreview', { open: true });
        else if (message.command === 'save') await session.document.save();
        else await vscode.commands.executeCommand('pinmapr.openTextEditor', uri);
        return;
      }
      case 'showText': {
        const position = session.document.positionAt(message.offset);
        await vscode.window.showTextDocument(session.document, {
          viewColumn: vscode.ViewColumn.Beside,
          selection: new vscode.Range(position, position),
        });
        return;
      }
    }
  }

  private update(analysis: Analysis): void {
    for (const session of this.sessions) {
      if (session.document.uri.toString() !== analysis.uri.toString() || !session.ready) continue;
      if (analysis.version !== session.document.version) continue;
      if (session.deviceText !== analysis.deviceText) {
        session.deviceText = analysis.deviceText;
        session.post({
          type: 'device',
          device: analysis.result.index ? deviceView(analysis.result.index) : null,
        });
      }
      const file = analysis.uri.path.slice(analysis.uri.path.lastIndexOf('/') + 1);
      session.lastState = boardState(analysis.result, file, analysis.version);
      session.post({ type: 'state', state: session.lastState });
      session.post({ type: 'dirty', dirty: session.document.isDirty });
    }
  }

  /** Latest state sent to the webview of `uri` (integration tests). */
  stateOf(uri: vscode.Uri): BoardState | undefined {
    return [...this.sessions].find((s) => s.document.uri.toString() === uri.toString() && s.ready)?.lastState;
  }

  isReady(uri: vscode.Uri): boolean {
    return [...this.sessions].some((s) => s.document.uri.toString() === uri.toString() && s.ready);
  }

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, file)).toString();
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data:`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link href="${uri('codicon.css')}" rel="stylesheet" id="vscode-codicon-stylesheet">
<link href="${uri('main.css')}" rel="stylesheet">
<title>pinmapr</title>
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" type="module" src="${uri('main.js')}"></script>
</body>
</html>`;
  }
}
