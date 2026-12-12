import * as vscode from 'vscode';
import { packFromReader, packsFromZip, type PackSource } from '@pinmapr/core';
import { isDirectory, readBytes, readText } from './files';

/** Read every file of a pack folder up front, so the core reader can stay synchronous. */
async function folderPack(dir: vscode.Uri): Promise<PackSource | undefined> {
  const manifest = await readText(vscode.Uri.joinPath(dir, 'pack.yaml'));
  if (manifest === undefined) return undefined;
  const files = new Map<string, string>([['pack.yaml', manifest]]);
  const source = packFromReader(dir.fsPath, (f) => files.get(f));
  if (!source) return undefined;
  for (const d of source.pack.devices) {
    const text = await readText(vscode.Uri.joinPath(dir, d.file));
    if (text !== undefined) files.set(d.file, text);
  }
  return source;
}

async function zipPacks(uri: vscode.Uri): Promise<PackSource[]> {
  const bytes = await readBytes(uri);
  return bytes ? packsFromZip(bytes, uri.fsPath) : [];
}

/** Packs at a location: a zip, a pack folder or a folder of pack folders and zips. */
export async function findPacks(location: vscode.Uri): Promise<PackSource[]> {
  if (location.path.toLowerCase().endsWith('.zip')) return zipPacks(location);
  const direct = await folderPack(location);
  if (direct) return [direct];
  if (!(await isDirectory(location))) return [];
  const out: PackSource[] = [];
  const entries = (await vscode.workspace.fs.readDirectory(location)).sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [name, type] of entries) {
    const child = vscode.Uri.joinPath(location, name);
    if (name.toLowerCase().endsWith('.zip')) out.push(...(await zipPacks(child)));
    else if (type & vscode.FileType.Directory) {
      const p = await folderPack(child);
      if (p) out.push(p);
    }
  }
  return out;
}

/** `pinmapr.dataPath` as a URI (absolute, or relative to the first workspace folder). */
export function dataPathSetting(): vscode.Uri | undefined {
  const value = vscode.workspace.getConfiguration('pinmapr').get<string>('dataPath', '').trim();
  if (!value) return undefined;
  if (/^([a-zA-Z]:[\\/]|\/|\\\\)/.test(value)) return vscode.Uri.file(value);
  const folder = vscode.workspace.workspaceFolders?.[0];
  return folder ? vscode.Uri.joinPath(folder.uri, value) : vscode.Uri.file(value);
}
