import * as vscode from 'vscode';

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

export async function isDirectory(uri: vscode.Uri): Promise<boolean> {
  try {
    return ((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.Directory) !== 0;
  } catch {
    return false;
  }
}

/** File content; an open (possibly unsaved) document wins over the file on disk. */
export async function readText(uri: vscode.Uri): Promise<string | undefined> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) return open.getText();
  try {
    return decoder.decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return undefined;
  }
}

export async function readBytes(uri: vscode.Uri): Promise<Uint8Array | undefined> {
  try {
    return await vscode.workspace.fs.readFile(uri);
  } catch {
    return undefined;
  }
}

export async function writeText(uri: vscode.Uri, text: string): Promise<void> {
  await vscode.workspace.fs.writeFile(uri, encoder.encode(text));
}

export const parentOf = (uri: vscode.Uri) => vscode.Uri.joinPath(uri, '..');

/**
 * Project root of a board, as in the CLI: the nearest directory with `.pinmapr/`,
 * `pinmapr.config.yaml` or `.git`; the board's directory if there is none.
 */
export async function findProjectRoot(board: vscode.Uri): Promise<vscode.Uri> {
  const start = parentOf(board);
  let dir = start;
  for (;;) {
    if (
      (await isDirectory(vscode.Uri.joinPath(dir, '.pinmapr'))) ||
      (await exists(vscode.Uri.joinPath(dir, 'pinmapr.config.yaml'))) ||
      (await exists(vscode.Uri.joinPath(dir, '.git')))
    ) {
      return dir;
    }
    const parent = parentOf(dir);
    if (parent.path === dir.path) return start;
    dir = parent;
  }
}

/** Path of `uri` relative to `base` with `/`, or the full path if it is not below `base`. */
export function relativePath(base: vscode.Uri, uri: vscode.Uri): string {
  const b = base.path.endsWith('/') ? base.path : `${base.path}/`;
  return uri.path.startsWith(b) ? uri.path.slice(b.length) : uri.fsPath;
}
