import * as vscode from 'vscode';
import { parse } from 'yaml';
import {
  DEVICE_DIR,
  devicePath,
  integrityOf,
  newBoardText,
  packDevices,
  PackError,
  packOfDeviceText,
  packRef,
  readPackDevice,
  type PackDeviceHit,
} from '@pinmapr/core';
import { BOARD_PATTERN, isBoard, type Analyzer } from './analysis';
import { exists, findProjectRoot, readText, writeText } from './files';
import { dataPathSetting, findPacks } from './packs';

export const VIEW_TYPE = 'pinmapr.boardEditor';

export function output(): vscode.OutputChannel {
  return (outputChannel ??= vscode.window.createOutputChannel('PinmapR'));
}
let outputChannel: vscode.OutputChannel | undefined;

/** The board of the active editor (text or visual), or one picked from the workspace. */
export async function activeBoard(ask = true): Promise<vscode.Uri | undefined> {
  const editorUri = vscode.window.activeTextEditor?.document.uri;
  if (editorUri && isBoard(editorUri)) return editorUri;
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (tab instanceof vscode.TabInputCustom && isBoard(tab.uri)) return tab.uri;
  if (tab instanceof vscode.TabInputText && isBoard(tab.uri)) return tab.uri;
  const boards = await vscode.workspace.findFiles(BOARD_PATTERN, '**/node_modules/**');
  if (boards.length === 1) return boards[0];
  if (!ask) return undefined;
  const pick = await vscode.window.showQuickPick(
    boards.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })),
    { placeHolder: 'Board file' },
  );
  return pick?.uri;
}

export interface ValidateSummary {
  boards: number;
  errors: number;
  warnings: number;
}

export async function validateWorkspace(analyzer: Analyzer): Promise<ValidateSummary> {
  const boards = await vscode.workspace.findFiles(BOARD_PATTERN, '**/node_modules/**');
  const summary = { boards: boards.length, errors: 0, warnings: 0 };
  for (const uri of boards.sort((a, b) => a.path.localeCompare(b.path))) {
    const document = await vscode.workspace.openTextDocument(uri);
    const { result } = await analyzer.analyze(document);
    summary.errors += result.diagnostics.filter((d) => d.severity === 'error').length;
    summary.warnings += result.diagnostics.filter((d) => d.severity === 'warning').length;
  }
  return summary;
}

interface DeviceChoice extends vscode.QuickPickItem {
  hit?: PackDeviceHit;
  vendored?: { part: string; text: string; pack: string };
}

/** Devices for a new board: vendored ones in the project and those in `pinmapr.dataPath`. */
async function deviceChoices(root: vscode.Uri): Promise<DeviceChoice[]> {
  const choices: DeviceChoice[] = [];
  const dataPath = dataPathSetting();
  const packs = dataPath ? await findPacks(dataPath) : [];
  const deviceDir = vscode.Uri.joinPath(root, DEVICE_DIR);
  const vendored = new Set<string>();
  if (await exists(deviceDir)) {
    for (const [name] of await vscode.workspace.fs.readDirectory(deviceDir)) {
      if (!name.endsWith('.json')) continue;
      const text = await readText(vscode.Uri.joinPath(deviceDir, name));
      if (text === undefined) continue;
      const part = name.slice(0, -'.json'.length);
      const pack = packOfDeviceText(packs, text);
      const pkg = (JSON.parse(text) as { package?: string }).package ?? '';
      // A vendored device needs its pack version: from a data pack or from another board using it.
      const ref = pack ? packRef(pack.pack) : await packFromBoards(part);
      if (!ref) continue;
      vendored.add(part);
      choices.push({
        label: part,
        description: `${pkg} · vendored · ${ref}`,
        vendored: { part, text, pack: ref },
      });
    }
  }
  for (const hit of packDevices(packs)) {
    if (vendored.has(hit.entry.part)) continue;
    choices.push({
      label: hit.entry.part,
      description: `${hit.entry.package} · ${packRef(hit.source.pack)}`,
      hit,
    });
  }
  return choices;
}

async function packFromBoards(part: string): Promise<string | undefined> {
  for (const uri of await vscode.workspace.findFiles(BOARD_PATTERN, '**/node_modules/**')) {
    const text = await readText(uri);
    try {
      const device = (parse(text ?? '') as { device?: { part?: string; pack?: string } } | null)?.device;
      if (device?.part === part && device.pack) return device.pack;
    } catch {
      // ignore unreadable boards
    }
  }
  return undefined;
}

export interface NewBoardInput {
  folder: vscode.Uri;
  part: string;
  name: string;
}

/** Create a board (vendoring the device if needed) and return its URI. Prompts for missing input. */
export async function newBoard(input?: Partial<NewBoardInput>): Promise<vscode.Uri | undefined> {
  const folder = input?.folder ?? vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!folder) throw new Error('Open a folder first.');
  const root = await findProjectRoot(vscode.Uri.joinPath(folder, 'x.pinmap.yaml'));
  const choices = await deviceChoices(root);
  if (choices.length === 0) {
    throw new Error(
      'No devices found. Set pinmapr.dataPath to a data pack (folder or zip) or vendor a device with `pinmapr pack add`.',
    );
  }
  const choice = input?.part
    ? choices.find((c) => c.label.toLowerCase() === input.part!.toLowerCase())
    : await vscode.window.showQuickPick(choices, {
        placeHolder: 'Device (part number)',
        matchOnDescription: true,
      });
  if (!choice) {
    if (input?.part) throw new Error(`${input.part} is neither vendored nor in pinmapr.dataPath.`);
    return undefined;
  }
  const name =
    input?.name ??
    (await vscode.window.showInputBox({
      prompt: 'Board name (file name without .pinmap.yaml)',
      validateInput: (v) =>
        /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(v) ? undefined : 'Letters, digits, - and _ only',
    }));
  if (!name) return undefined;
  const target = vscode.Uri.joinPath(folder, `${name}.pinmap.yaml`);
  if (await exists(target)) throw new Error(`${vscode.workspace.asRelativePath(target)} already exists.`);

  let device: { part: string; text: string; pack: string };
  if (choice.vendored) device = choice.vendored;
  else {
    try {
      const d = readPackDevice(choice.hit!);
      device = { part: d.part, text: d.text, pack: d.packRef };
    } catch (e) {
      if (e instanceof PackError) throw new Error(e.message, { cause: e });
      throw e;
    }
    await writeText(vscode.Uri.joinPath(root, devicePath(device.part)), device.text);
  }
  await writeText(
    target,
    newBoardText({
      name,
      part: device.part,
      pack: device.pack,
      integrity: integrityOf(device.text),
      designator: 'U1',
    }),
  );
  return target;
}
