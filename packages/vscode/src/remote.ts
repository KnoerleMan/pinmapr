import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import { packsFromZip, type PackSource } from '@pinmapr/core';
import { exists, readBytes } from './files';
import { dataPathSetting, findPacks } from './packs';
import { newestTag, packAssets, parseDataRepo, type DataRepo, type Release } from './remote-logic';
import { output } from './commands';

const run = promisify(execFile);

/**
 * Data pack sources in the documented order: local `pinmapr.dataPath`, then GitHub Release assets of
 * `pinmapr.dataRepo` (signed in with the VS Code GitHub session when the repository is private), then a
 * git sparse checkout of the newest tag (works for GitHub and Azure Repos with the user's git credentials).
 * Downloads are cached in the extension's global storage.
 */
export class PackSources {
  constructor(private readonly storage: vscode.Uri) {}

  async local(): Promise<PackSource[]> {
    const path = dataPathSetting();
    return path ? findPacks(path) : [];
  }

  async remote(): Promise<PackSource[]> {
    const repo = parseDataRepo(vscode.workspace.getConfiguration('pinmapr').get<string>('dataRepo', ''));
    if (!repo) return [];
    return vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'pinmapr: fetching data packs' },
      async () => {
        if (repo.kind === 'github') {
          try {
            return await this.github(repo);
          } catch (e) {
            output().appendLine(`GitHub release assets unavailable (${(e as Error).message}); trying git.`);
          }
        }
        return this.git(repo.kind === 'github' ? repo.gitUrl : repo.url);
      },
    );
  }

  /** Local packs first, then remote ones (a pack version already found locally is not added again). */
  async all(includeRemote = true): Promise<PackSource[]> {
    const local = await this.local();
    if (!includeRemote) return local;
    let remote: PackSource[] = [];
    try {
      remote = await this.remote();
    } catch (e) {
      output().appendLine(`Remote data packs unavailable: ${(e as Error).message}`);
      void vscode.window.showWarningMessage(
        `pinmapr: remote data packs unavailable: ${(e as Error).message}`,
      );
    }
    const seen = new Set(local.map((p) => `${p.pack.name}@${p.pack.version}`));
    return [...local, ...remote.filter((p) => !seen.has(`${p.pack.name}@${p.pack.version}`))];
  }

  private async github(repo: Extract<DataRepo, { kind: 'github' }>): Promise<PackSource[]> {
    const api = vscode.workspace
      .getConfiguration('pinmapr')
      .get<string>('githubApiUrl', 'https://api.github.com')
      .replace(/\/$/, '');
    let token: string | undefined;
    const request = async (url: string, accept: string): Promise<Response> => {
      const headers: Record<string, string> = { Accept: accept, 'User-Agent': 'pinmapr-vscode' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      let res = await fetch(url, { headers });
      if (!token && [401, 403, 404].includes(res.status)) {
        // Private repository: ask for the VS Code GitHub session.
        const session = await vscode.authentication.getSession('github', ['repo'], { createIfNone: true });
        token = session.accessToken;
        headers['Authorization'] = `Bearer ${token}`;
        res = await fetch(url, { headers });
      }
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return res;
    };
    const releases = (await (
      await request(
        `${api}/repos/${repo.owner}/${repo.repo}/releases?per_page=20`,
        'application/vnd.github+json',
      )
    ).json()) as Release[];
    const found = packAssets(releases);
    if (!found) throw new Error(`no release of ${repo.owner}/${repo.repo} has data pack assets`);
    const packs: PackSource[] = [];
    for (const asset of found.assets) {
      const cached = vscode.Uri.joinPath(this.storage, 'packs', asset.name);
      let bytes = (await exists(cached)) ? await readBytes(cached) : undefined;
      if (!bytes) {
        const res = await request(
          `${api}/repos/${repo.owner}/${repo.repo}/releases/assets/${asset.id}`,
          'application/octet-stream',
        );
        bytes = new Uint8Array(await res.arrayBuffer());
        await vscode.workspace.fs.writeFile(cached, bytes);
      }
      packs.push(...packsFromZip(bytes, `${repo.owner}/${repo.repo} ${found.tag}: ${asset.name}`));
    }
    return packs;
  }

  private async git(url: string): Promise<PackSource[]> {
    const { stdout } = await run('git', ['ls-remote', '--tags', '--refs', url], { timeout: 60_000 });
    const tag = newestTag(stdout);
    if (!tag) throw new Error(`${url} has no version tags`);
    const id = createHash('sha256').update(url).digest('hex').slice(0, 16);
    const dir = vscode.Uri.joinPath(this.storage, 'git', id, tag);
    if (!(await exists(vscode.Uri.joinPath(dir, 'data')))) {
      await vscode.workspace.fs.delete(dir, { recursive: true }).then(undefined, () => undefined);
      const clone = (filter: boolean) =>
        run(
          'git',
          [
            'clone',
            '--depth',
            '1',
            ...(filter ? ['--filter=blob:none'] : []),
            '--sparse',
            '--branch',
            tag,
            url,
            dir.fsPath,
          ],
          { timeout: 300_000 },
        );
      try {
        await clone(true);
      } catch {
        // Servers without partial clone support (and plain local repositories).
        await vscode.workspace.fs.delete(dir, { recursive: true }).then(undefined, () => undefined);
        await clone(false);
      }
      await run('git', ['-C', dir.fsPath, 'sparse-checkout', 'set', 'data'], { timeout: 300_000 });
    }
    return (await findPacks(vscode.Uri.joinPath(dir, 'data'))).map((p) => ({
      ...p,
      location: `${url} ${tag}: ${p.location}`,
    }));
  }
}
