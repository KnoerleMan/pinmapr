import * as vscode from 'vscode';
import { parse } from 'yaml';
import {
  compareVersions,
  DEVICE_DIR,
  devicePath,
  formatImpacts,
  integrityOf,
  newBoardText,
  packDevices,
  PackError,
  packOfDeviceText,
  packRef,
  readPackDevice,
  upgradeImpact,
  type PackDeviceHit,
  type PackSource,
  type UpgradeImpact,
} from '@pinmapr/core';
import { BOARD_PATTERN } from './analysis';
import { exists, findProjectRoot, parentOf, readText, writeText } from './files';
import { minimalEdit } from './editor/minimal-edit';
import { toWorkspaceEdit } from './providers';
import type { PackSources } from './remote';

interface DeviceChoice extends vscode.QuickPickItem {
  family: string;
  part: string;
  hit?: PackDeviceHit;
  vendored?: { text: string; pack: string };
}

interface BoardDevice {
  uri: vscode.Uri;
  text: string;
  part: string;
  pack: string;
}

async function boardsInWorkspace(): Promise<BoardDevice[]> {
  const out: BoardDevice[] = [];
  for (const uri of await vscode.workspace.findFiles(BOARD_PATTERN, '**/node_modules/**')) {
    const text = await readText(uri);
    try {
      const device = (parse(text ?? '') as { device?: { part?: unknown; pack?: unknown } } | null)?.device;
      if (typeof device?.part === 'string' && typeof device.pack === 'string') {
        out.push({ uri, text: text!, part: device.part, pack: device.pack });
      }
    } catch {
      // unreadable boards are reported by validation
    }
  }
  return out.sort((a, b) => a.uri.path.localeCompare(b.uri.path));
}

/** Vendored devices of the project (with their pack version) and the devices of all packs. */
async function deviceChoices(root: vscode.Uri, packs: PackSource[]): Promise<DeviceChoice[]> {
  const choices: DeviceChoice[] = [];
  const deviceDir = vscode.Uri.joinPath(root, DEVICE_DIR);
  const vendored = new Set<string>();
  const boards = await boardsInWorkspace();
  if (await exists(deviceDir)) {
    for (const [name] of await vscode.workspace.fs.readDirectory(deviceDir)) {
      if (!name.endsWith('.json')) continue;
      const text = await readText(vscode.Uri.joinPath(deviceDir, name));
      if (text === undefined) continue;
      const part = name.slice(0, -'.json'.length);
      const pack = packOfDeviceText(packs, text);
      // A vendored device needs its pack version: from a data pack or from a board using it.
      const ref = pack ? packRef(pack.pack) : boards.find((b) => b.part === part)?.pack;
      if (!ref) continue;
      vendored.add(part);
      const pkg = (JSON.parse(text) as { package?: string }).package ?? '';
      choices.push({
        label: part,
        description: `${pkg} · vendored · ${ref}`,
        family: ref.split('@')[0]!,
        part,
        vendored: { text, pack: ref },
      });
    }
  }
  // Newest version per part first, so `find` picks it.
  const hits = packDevices(packs).sort((a, b) =>
    compareVersions(b.source.pack.version, a.source.pack.version),
  );
  for (const hit of hits) {
    if (vendored.has(hit.entry.part) || choices.some((c) => c.part === hit.entry.part)) continue;
    choices.push({
      label: hit.entry.part,
      description: `${hit.entry.package} · ${packRef(hit.source.pack)}`,
      detail: hit.source.location,
      family: hit.source.pack.name,
      part: hit.entry.part,
      hit,
    });
  }
  return choices;
}

export interface NewBoardInput {
  folder: vscode.Uri;
  part: string;
  name: string;
}

/**
 * New Board wizard: vendor family (data pack), device and package (one entry per part number), board
 * name. Vendors the device file if needed. Missing input is asked for; with all input given it runs
 * without UI (tests, scripts).
 */
/** No device data is reachable (no local pack, remote blocked or not configured). */
export class NoDevicesError extends Error {
  constructor() {
    super(
      'No device data found. Download the data pack (pinmapr-data-*.zip) from the pinmapr release page and choose it, or set pinmapr.dataPath.',
    );
  }
}

export async function newBoard(
  sources: PackSources,
  input?: Partial<NewBoardInput>,
): Promise<vscode.Uri | undefined> {
  const folder = input?.folder ?? vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!folder) throw new Error('New Board needs an open folder: use File → Open Folder… first.');
  const root = await findProjectRoot(vscode.Uri.joinPath(folder, 'x.pinmap.yaml'));
  const local = await sources.all(false);
  let choices = await deviceChoices(root, local);
  // Remote sources only when the device is not available locally (or the user browses).
  if (!input?.part || !choices.some((c) => c.part.toLowerCase() === input.part!.toLowerCase())) {
    choices = await deviceChoices(root, await sources.all(true));
  }
  if (choices.length === 0) {
    throw new NoDevicesError();
  }
  let choice: DeviceChoice | undefined;
  if (input?.part) {
    choice = choices.find((c) => c.part.toLowerCase() === input.part!.toLowerCase());
    if (!choice) throw new Error(`${input.part} is not vendored and not in any data pack.`);
  } else {
    const families = [...new Set(choices.map((c) => c.family))].sort();
    const family =
      families.length === 1
        ? families[0]
        : (
            await vscode.window.showQuickPick(
              families.map((f) => ({
                label: f,
                description: `${choices.filter((c) => c.family === f).length} devices`,
              })),
              { placeHolder: 'Vendor family (data pack)', title: 'New Board (1/3)' },
            )
          )?.label;
    if (!family) return undefined;
    choice = await vscode.window.showQuickPick(
      choices.filter((c) => c.family === family),
      { placeHolder: 'Device and package (part number)', matchOnDescription: true, title: 'New Board (2/3)' },
    );
    if (!choice) return undefined;
  }
  const name =
    input?.name ??
    (await vscode.window.showInputBox({
      title: 'New Board (3/3)',
      prompt: 'Board name: the file becomes <name>.pinmap.yaml',
      placeHolder: 'e.g. motor_controller',
      validateInput: (v) =>
        /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(v) ? undefined : 'Letters, digits, - and _ only',
    }));
  if (!name) return undefined;
  const target = vscode.Uri.joinPath(folder, `${name}.pinmap.yaml`);
  if (await exists(target)) throw new Error(`${vscode.workspace.asRelativePath(target)} already exists.`);

  let device: { part: string; text: string; pack: string };
  if (choice.vendored) device = { part: choice.part, ...choice.vendored };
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
  // A first board in a project also gets a code generation config, so Generate works right away.
  const codegen = vscode.Uri.joinPath(
    root,
    vscode.workspace.getConfiguration('pinmapr', target).get<string>('codegenConfig', 'pinmapr.codegen.yaml'),
  );
  if (!(await exists(codegen))) {
    const board = target.path.slice(parentOf(codegen).path.replace(/\/$/, '').length + 1);
    await writeText(codegen, newCodegenText(board));
  }
  return target;
}

/** The default `pinmapr.codegen.yaml`: the built-in templates into `generated/`. */
export function newCodegenText(board: string): string {
  return `# Code generation: run Generate (or \`pinmapr generate\`); CI runs \`pinmapr generate --check\`.
# Built-in templates: cpp-header, c-defines, markdown-pinout. Own templates: template: path/to/file.liquid
schema: pinmapr/codegen-1
board: ${board}
generators:
  - template: cpp-header
    output: generated/pins.hpp
  - template: c-defines
    output: generated/pins.h
  - template: markdown-pinout
    output: generated/pinout.md
`;
}

export interface UpgradePlan {
  impacts: UpgradeImpact[];
  report: string;
  /** Device files to write: project root + part → content. */
  devices: { uri: vscode.Uri; text: string }[];
  boards: { uri: vscode.Uri; before: string; after: string }[];
}

/** For every board, the newest available pack version of its family that contains its part. */
export async function planUpgrade(sources: PackSources): Promise<UpgradePlan> {
  const packs = await sources.all(true);
  const plan: UpgradePlan = { impacts: [], report: '', devices: [], boards: [] };
  for (const board of await boardsInWorkspace()) {
    const [family, version] = board.pack.split('@') as [string, string | undefined];
    const newest = packDevices(packs)
      .filter((h) => h.source.pack.name === family && h.entry.part.toLowerCase() === board.part.toLowerCase())
      .sort((a, b) => compareVersions(b.source.pack.version, a.source.pack.version))[0];
    if (!newest || !version || compareVersions(newest.source.pack.version, version) <= 0) continue;
    let device;
    try {
      device = readPackDevice(newest);
    } catch (e) {
      if (e instanceof PackError) throw new Error(e.message, { cause: e });
      throw e;
    }
    const root = await findProjectRoot(board.uri);
    const deviceUri = vscode.Uri.joinPath(root, devicePath(device.part));
    const impact = upgradeImpact({
      boardText: board.text,
      boardFile: vscode.workspace.asRelativePath(board.uri),
      configText: await readText(vscode.Uri.joinPath(root, 'pinmapr.config.yaml')),
      oldDeviceText: await readText(deviceUri),
      newDeviceText: device.text,
      newPack: device.packRef,
    });
    plan.impacts.push(impact);
    if (!plan.devices.some((d) => d.uri.toString() === deviceUri.toString()))
      plan.devices.push({ uri: deviceUri, text: device.text });
    plan.boards.push({ uri: board.uri, before: board.text, after: impact.updatedText });
  }
  plan.report = formatImpacts(plan.impacts);
  return plan;
}

/** Write the new device files and update the boards (as saved text edits). */
export async function applyUpgrade(plan: UpgradePlan): Promise<void> {
  for (const d of plan.devices) await writeText(d.uri, d.text);
  for (const b of plan.boards) {
    const document = await vscode.workspace.openTextDocument(b.uri);
    if (document.getText() !== b.before)
      throw new Error(`${vscode.workspace.asRelativePath(b.uri)} changed meanwhile; run the upgrade again.`);
    await vscode.workspace.applyEdit(toWorkspaceEdit(document, minimalEdit(b.before, b.after)));
    await document.save();
  }
}

export async function upgradePackCommand(
  sources: PackSources,
  options?: { apply?: boolean },
): Promise<UpgradePlan | undefined> {
  const plan = await planUpgrade(sources);
  if (!plan.impacts.length) {
    void vscode.window.showInformationMessage(
      'pinmapr: every board already uses the newest available data pack.',
    );
    return plan;
  }
  let apply = options?.apply;
  if (apply === undefined) {
    const report = await vscode.workspace.openTextDocument({ language: 'markdown', content: plan.report });
    await vscode.window.showTextDocument(report, { preview: true });
    await vscode.commands.executeCommand('markdown.showPreview', report.uri);
    const errors = plan.impacts.reduce(
      (n, i) => n + i.newDiagnostics.filter((d) => d.severity === 'error').length,
      0,
    );
    const choice = await vscode.window.showWarningMessage(
      `Upgrade ${plan.boards.length} board(s) to the newest data pack?` +
        (errors ? ` ${errors} new error(s), see the report.` : ''),
      { modal: true },
      'Upgrade',
    );
    apply = choice === 'Upgrade';
  }
  if (apply) {
    await applyUpgrade(plan);
    void vscode.window.showInformationMessage(`pinmapr: upgraded ${plan.boards.length} board(s).`);
  }
  return plan;
}
