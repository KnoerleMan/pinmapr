import * as vscode from 'vscode';
import type { Generator } from '@pinmapr/model';
import { generatorName } from '@pinmapr/codegen';
import type { Analyzer } from './analysis';
import { activeBoard } from './commands';
import { readText } from './files';
import { codegenProject, render, type CodegenProject } from './generation';

export const PREVIEW_SCHEME = 'pinmapr-preview';

export type PreviewStatus = 'up to date' | 'out of date' | 'missing' | 'not run';

export interface PreviewEntry {
  generator: Generator;
  name: string;
  /** The committed file. */
  uri: vscode.Uri;
  /** Read-only live preview document. */
  previewUri: vscode.Uri;
  content: string | undefined;
  status: PreviewStatus;
}

/** Preview URI for a generated file: same path (so the language is detected), original URI in the query. */
export const previewUriOf = (file: vscode.Uri) =>
  vscode.Uri.from({ scheme: PREVIEW_SCHEME, path: file.path, query: file.toString() });

/**
 * Live preview of every generator of the active board's project, rendered from the unsaved board text.
 * Built-in and user templates render on every change; external commands only on request.
 */
export class Preview
  implements vscode.TreeDataProvider<PreviewEntry | string>, vscode.TextDocumentContentProvider
{
  private project: CodegenProject | undefined;
  private entries: PreviewEntry[] = [];
  private error: string | undefined;
  /** External generators the user asked to run (by output path); run again on every refresh. */
  private readonly runExternal = new Set<string>();
  private readonly treeChanged = new vscode.EventEmitter<void>();
  private readonly docChanged = new vscode.EventEmitter<vscode.Uri>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> = Promise.resolve();
  /** Watches the generated files of the current project (deleted, written outside VS Code, ...). */
  private watcher: vscode.FileSystemWatcher | undefined;
  readonly onDidChangeTreeData = this.treeChanged.event;
  readonly onDidChange = this.docChanged.event;

  constructor(private readonly analyzer: Analyzer) {}

  register(context: vscode.ExtensionContext): void {
    context.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, this),
      vscode.window.registerTreeDataProvider('pinmapr.generatedFiles', this),
      this.analyzer.onDidAnalyze((a) => {
        if (this.project && a.uri.toString() === this.project.boardUri.toString()) this.schedule();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.follow()),
      vscode.window.tabGroups.onDidChangeTabs(() => this.follow()),
      vscode.workspace.onDidSaveTextDocument((d) => {
        if (
          this.entries.some((e) => e.uri.toString() === d.uri.toString()) ||
          d.uri.path.endsWith('.liquid')
        ) {
          this.schedule();
        }
      }),
      vscode.commands.registerCommand('pinmapr.preview.refresh', () => this.refresh()),
      vscode.commands.registerCommand('pinmapr.preview.open', (e: PreviewEntry) => this.open(e)),
      vscode.commands.registerCommand('pinmapr.preview.compare', (e: PreviewEntry) => this.compare(e)),
      vscode.commands.registerCommand('pinmapr.preview.runExternal', (e: PreviewEntry) => this.run(e)),
      vscode.commands.registerCommand('pinmapr.showCodePreview', async (options?: { open?: boolean }) => {
        await this.follow(true);
        await vscode.commands.executeCommand('pinmapr.generatedFiles.focus');
        if (options?.open) await this.openFirst();
        return this.snapshot();
      }),
    );
    context.subscriptions.push({ dispose: () => this.watcher?.dispose() });
    void this.follow();
  }

  /** The board of the project shown in the view. */
  board(): vscode.Uri | undefined {
    return this.project?.boardUri;
  }

  private watch(project: CodegenProject): void {
    this.watcher?.dispose();
    this.watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(project.baseDir, '**/*'),
    );
    const changed = (uri: vscode.Uri) => {
      const s = uri.toString();
      // A deleted folder is reported as one event for the folder.
      if (this.entries.some((e) => e.uri.toString() === s || e.uri.toString().startsWith(`${s}/`))) {
        this.schedule();
      }
    };
    this.watcher.onDidCreate(changed);
    this.watcher.onDidChange(changed);
    this.watcher.onDidDelete(changed);
  }

  /** Switch to the project of the active board (or the only board). */
  private async follow(force = false): Promise<void> {
    const board = await activeBoard(false);
    if (!board) return;
    let project: CodegenProject;
    try {
      project = await codegenProject(board);
    } catch (e) {
      if (force) this.setError(e);
      return;
    }
    if (!force && this.project?.configUri.toString() === project.configUri.toString()) return;
    this.project = project;
    this.watch(project);
    await this.refresh();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(), 300);
  }

  /** Re-render the preview (serialized; integration tests await it). */
  refresh(): Promise<void> {
    this.running = this.running.then(() => this.renderNow());
    return this.running;
  }

  private async renderNow(): Promise<void> {
    if (!this.project) return;
    try {
      this.project = await codegenProject(this.project.boardUri);
      const trusted = vscode.workspace.isTrusted;
      const rendered = await render(
        this.analyzer,
        this.project,
        (g) => trusted && this.runExternal.has(g.output),
      );
      const entries: PreviewEntry[] = [];
      for (const g of this.project.config.generators) {
        const file = rendered.files.find((f) => f.generator === g);
        const uri = vscode.Uri.joinPath(this.project.baseDir, g.output);
        const committed = await readText(uri);
        const content = file?.content;
        const status: PreviewStatus =
          content === undefined
            ? 'not run'
            : committed === undefined
              ? 'missing'
              : committed.replace(/\r\n/g, '\n') === content
                ? 'up to date'
                : 'out of date';
        entries.push({
          generator: g,
          name: generatorName(g),
          uri,
          previewUri: previewUriOf(uri),
          content,
          status,
        });
      }
      this.entries = entries;
      this.error = undefined;
    } catch (e) {
      this.setError(e, false);
    }
    this.treeChanged.fire();
    for (const e of this.entries) this.docChanged.fire(e.previewUri);
  }

  private setError(e: unknown, fire = true): void {
    this.error = e instanceof Error ? e.message : String(e);
    if (fire) this.treeChanged.fire();
  }

  /** Current entries (integration tests). */
  snapshot(): {
    error: string | undefined;
    entries: { name: string; status: PreviewStatus; content: string | undefined }[];
  } {
    return {
      error: this.error,
      entries: this.entries.map(({ name, status, content }) => ({ name, status, content })),
    };
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    const entry = this.entries.find((e) => e.previewUri.toString() === uri.toString());
    if (!entry) return '';
    if (entry.content === undefined) {
      return `External generator '${entry.name}' has not run. Use "Run External Generator" in the pinmapr Generated Files view.\n`;
    }
    return entry.content;
  }

  async open(entry: PreviewEntry, preview = true): Promise<void> {
    const document = await vscode.workspace.openTextDocument(entry.previewUri);
    await vscode.window.showTextDocument(document, { preview, viewColumn: vscode.ViewColumn.Beside });
  }

  /**
   * The visual editor's "Preview code" button: open the live preview next to the active editor. With
   * several generated files the user picks one (or all) in a quick pick showing their status.
   */
  private async openFirst(): Promise<void> {
    await this.running;
    const rendered = this.entries.filter((e) => e.content !== undefined);
    if (rendered.length === 1) {
      await this.open(rendered[0]!);
      return;
    }
    if (rendered.length > 1) {
      type Item = vscode.QuickPickItem & { entries: PreviewEntry[] };
      const items: Item[] = rendered.map((e) => ({
        label: `$(file-code) ${vscode.workspace.asRelativePath(e.uri)}`,
        description: e.status,
        detail: `${e.name}: ${e.generator.template ?? e.generator.command}`,
        entries: [e],
      }));
      items.push({
        label: '$(files) All generated files',
        description: `${rendered.length} files`,
        entries: rendered,
      });
      const pick = await vscode.window.showQuickPick(items, {
        title: 'pinmapr: Preview Generated Code',
        placeHolder: 'Pick the generated file to preview; it follows every edit of the board',
        matchOnDetail: true,
      });
      for (const e of pick?.entries ?? []) await this.open(e, pick!.entries.length === 1);
      return;
    }
    const why =
      this.error ??
      (this.entries.length ? 'only external generators, which run on request' : 'nothing to generate');
    void vscode.window.showWarningMessage(
      `pinmapr: no code preview: ${why}. See the pinmapr Generated Files view in the Explorer.`,
    );
  }

  async compare(entry: PreviewEntry): Promise<void> {
    await vscode.commands.executeCommand(
      'vscode.diff',
      entry.uri,
      entry.previewUri,
      `${vscode.workspace.asRelativePath(entry.uri)}: committed ↔ preview`,
      { viewColumn: vscode.ViewColumn.Beside, preview: true },
    );
  }

  async run(entry: PreviewEntry): Promise<void> {
    if (!vscode.workspace.isTrusted) {
      void vscode.window.showWarningMessage('pinmapr: external generators run only in trusted workspaces.');
      return;
    }
    this.runExternal.add(entry.generator.output);
    await this.refresh();
  }

  getTreeItem(element: PreviewEntry | string): vscode.TreeItem {
    if (typeof element === 'string') {
      const item = new vscode.TreeItem(element);
      item.iconPath = new vscode.ThemeIcon('error');
      item.tooltip = element;
      if (/no .* yet/.test(element)) {
        // No codegen config: clicking offers to create the default one.
        item.iconPath = new vscode.ThemeIcon('info');
        item.tooltip = `${element} Click to create one.`;
        item.command = { command: 'pinmapr.preview.generate', title: 'Create Config' };
      }
      return item;
    }
    const item = new vscode.TreeItem(vscode.workspace.asRelativePath(element.uri));
    item.description = element.status;
    item.tooltip = `${element.name}: ${element.generator.template ?? element.generator.command}`;
    item.iconPath = new vscode.ThemeIcon(
      { 'up to date': 'pass', 'out of date': 'diff', missing: 'new-file', 'not run': 'run' }[element.status],
    );
    item.contextValue = element.generator.command !== undefined ? 'external' : 'template';
    item.command =
      element.status === 'out of date'
        ? { command: 'pinmapr.preview.compare', title: 'Compare', arguments: [element] }
        : element.status === 'not run'
          ? { command: 'pinmapr.preview.runExternal', title: 'Run', arguments: [element] }
          : { command: 'pinmapr.preview.open', title: 'Open Preview', arguments: [element] };
    return item;
  }

  getChildren(element?: PreviewEntry | string): (PreviewEntry | string)[] {
    if (element) return [];
    if (this.error) return [this.error];
    return this.entries;
  }
}
