import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { zipSync } from 'fflate';
import { parse, stringify } from 'yaml';
import { api, boardUri, revertAll, workspaceDir } from './helpers';

const config = () => vscode.workspace.getConfiguration('pinmapr');
const set = (key: string, value: string | undefined) =>
  config().update(key, value, vscode.ConfigurationTarget.Workspace);

/** The stm32h7 pack from pinmapr.dataPath with a new version and optionally a changed STM32H743ZITx. */
function packFiles(version: string, breakPa9: boolean): Record<string, Uint8Array> {
  const dir = join(config().get<string>('dataPath')!, 'stm32h7');
  const manifest = parse(readFileSync(join(dir, 'pack.yaml'), 'utf8')) as {
    version: string;
    devices: { part: string; file: string; sha256: string }[];
  };
  manifest.version = version;
  const files: Record<string, Uint8Array> = {};
  for (const name of readdirSync(join(dir, 'devices'))) {
    let text = readFileSync(join(dir, 'devices', name), 'utf8');
    if (breakPa9 && name === 'STM32H743ZITx.json') {
      const device = JSON.parse(text) as { pins: { name: string; signals: { name: string }[] }[] };
      const pa9 = device.pins.find((p) => p.name === 'PA9')!;
      pa9.signals = pa9.signals.filter((s) => s.name !== 'USART1_TX');
      text = JSON.stringify(device, null, 2) + '\n';
      manifest.devices.find((d) => d.part === 'STM32H743ZITx')!.sha256 = createHash('sha256')
        .update(text)
        .digest('hex');
    }
    files[`devices/${name}`] = new TextEncoder().encode(text);
  }
  files['pack.yaml'] = new TextEncoder().encode(stringify(manifest));
  return files;
}

export function packTests(): void {
  describe('data packs', () => {
    let server: Server;
    let port = 0;
    const requests: string[] = [];

    before(async () => {
      const files = packFiles('2027.01.0', true);
      const zip = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [`stm32h7/${k}`, v])));
      server = createServer((req, res) => {
        requests.push(req.url ?? '');
        if (req.url?.startsWith('/repos/acme/packs/releases?')) {
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify([
              {
                tag_name: 'v2027.01.0',
                draft: false,
                prerelease: false,
                assets: [{ id: 7, name: 'pinmapr-data-stm32h7-2027.01.0.zip' }],
              },
            ]),
          );
        } else if (req.url === '/repos/acme/packs/releases/assets/7') {
          res.setHeader('Content-Type', 'application/octet-stream');
          res.end(Buffer.from(zip));
        } else {
          res.statusCode = 404;
          res.end();
        }
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      port = (server.address() as { port: number }).port;
    });

    after(async () => {
      server.close();
      await set('dataRepo', '');
      await set('githubApiUrl', undefined);
    });
    afterEach(revertAll);

    it('Upgrade Pack: shows the impact from GitHub release assets, then upgrades the board', async () => {
      await set('dataRepo', 'acme/packs');
      await set('githubApiUrl', `http://127.0.0.1:${port}`);
      const board = boardUri();
      const device = vscode.Uri.joinPath(
        workspaceDir(),
        'sensorboard',
        '.pinmapr',
        'devices',
        'STM32H743ZITx.json',
      );
      const originalBoard = await vscode.workspace.fs.readFile(board);
      const originalDevice = await vscode.workspace.fs.readFile(device);
      try {
        type Plan = {
          impacts: { from: string; to: string; newDiagnostics: { rule: string; signal?: string }[] }[];
          report: string;
        };
        const plan = await vscode.commands.executeCommand<Plan>('pinmapr.upgradePack', { apply: false });
        assert.equal(plan.impacts.length, 1);
        assert.equal(plan.impacts[0]!.from, 'stm32h7@2026.12.0');
        assert.equal(plan.impacts[0]!.to, 'stm32h7@2027.01.0');
        assert.deepEqual(
          plan.impacts[0]!.newDiagnostics.map((d) => `${d.rule} ${d.signal}`),
          ['signal-unavailable debug_uart.tx'],
        );
        assert.ok(plan.report.includes('| PA9 |  | USART1_TX |'), plan.report);
        assert.ok(requests.includes('/repos/acme/packs/releases/assets/7'));
        // Nothing written yet.
        assert.deepEqual(await vscode.workspace.fs.readFile(board), originalBoard);

        await vscode.commands.executeCommand('pinmapr.upgradePack', { apply: true });
        const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(board));
        assert.match(text, /pack: stm32h7@2027\.01\.0/);
        const vendored = JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(device))) as {
          pins: { name: string; signals: { name: string }[] }[];
        };
        const pa9 = vendored.pins.find((p) => p.name === 'PA9')!;
        assert.ok(!pa9.signals.some((x) => x.name === 'USART1_TX'), 'the new device file is vendored');
        const analysis = await (await api()).analyzer.analyze(await vscode.workspace.openTextDocument(board));
        assert.deepEqual(
          analysis.result.diagnostics.map((d) => d.rule),
          ['signal-unavailable'],
        );
      } finally {
        await vscode.workspace.fs.writeFile(board, originalBoard);
        await vscode.workspace.fs.writeFile(device, originalDevice);
        await set('dataRepo', '');
        await set('githubApiUrl', undefined);
      }
    });

    it('New Board: vendors a device from a git repository tag when it is not available locally', async () => {
      const repo = mkdtempSync(join(tmpdir(), 'pinmapr-packs-git-'));
      const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
      for (const [name, bytes] of Object.entries(packFiles('2027.02.0', false))) {
        mkdirSync(join(repo, 'data', 'stm32h7', name, '..'), { recursive: true });
        writeFileSync(join(repo, 'data', 'stm32h7', name), bytes);
      }
      writeFileSync(join(repo, 'README.md'), 'not part of the sparse checkout\n');
      git('init', '-q', '-b', 'main');
      git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'add', '.');
      git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'packs');
      git('tag', 'v2027.02.0');
      const dataPath = config().get<string>('dataPath');
      const folder = vscode.Uri.joinPath(workspaceDir(), 'sensorboard');
      const device = vscode.Uri.joinPath(folder, '.pinmapr', 'devices', 'STM32H743AGIx.json');
      let uri: vscode.Uri | undefined;
      try {
        await set('dataPath', '');
        await set('dataRepo', repo);
        uri = await vscode.commands.executeCommand<vscode.Uri>('pinmapr.newBoard', {
          folder,
          part: 'STM32H743AGIx',
          name: 'from-git',
        });
        assert.ok(uri);
        assert.match(
          new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)),
          /pack: stm32h7@2027\.02\.0/,
        );
        await vscode.workspace.fs.stat(device);
        const analysis = await (await api()).analyzer.analyze(await vscode.workspace.openTextDocument(uri));
        assert.deepEqual(analysis.result.diagnostics, []);
      } finally {
        await set('dataPath', dataPath);
        await set('dataRepo', '');
        if (uri) await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        await vscode.workspace.fs.delete(uri);
        await vscode.workspace.fs.delete(device).then(undefined, () => undefined);
        rmSync(repo, { recursive: true, force: true });
      }
    });
  });
}
