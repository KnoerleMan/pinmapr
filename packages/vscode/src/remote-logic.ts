// Pure helpers for remote data pack sources (unit-tested).
import { compareVersions } from '@pinmapr/core';

export type DataRepo =
  { kind: 'github'; owner: string; repo: string; gitUrl: string } | { kind: 'git'; url: string };

/** `owner/repo`, a GitHub URL, or any other git URL (e.g. Azure Repos). */
export function parseDataRepo(value: string): DataRepo | undefined {
  const v = value.trim();
  if (!v) return undefined;
  const short = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(v);
  if (short) {
    const [, owner, repo] = short as unknown as [string, string, string];
    return { kind: 'github', owner, repo, gitUrl: `https://github.com/${owner}/${repo}.git` };
  }
  const gh = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(\.git)?\/?$/.exec(v);
  if (gh)
    return {
      kind: 'github',
      owner: gh[1]!,
      repo: gh[2]!,
      gitUrl: `https://github.com/${gh[1]}/${gh[2]}.git`,
    };
  return { kind: 'git', url: v };
}

export const PACK_ASSET = /^pinmapr-data-([a-z0-9][a-z0-9-]*?)-(\d{4}\.\d{2}\.\d+)\.zip$/;

export interface ReleaseAsset {
  id: number;
  name: string;
}

export interface Release {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

/** Pack zips of the newest published release that has any. */
export function packAssets(
  releases: readonly Release[],
): { tag: string; assets: ReleaseAsset[] } | undefined {
  for (const r of releases) {
    if (r.draft || r.prerelease) continue;
    const assets = r.assets.filter((a) => PACK_ASSET.test(a.name));
    if (assets.length) return { tag: r.tag_name, assets };
  }
  return undefined;
}

/** Newest version tag (`v2026.12.0`, `2026.12.0`) from `git ls-remote --tags` output. */
export function newestTag(lsRemote: string): string | undefined {
  const tags = lsRemote
    .split('\n')
    .map((l) => /refs\/tags\/(v?(\d+(\.\d+)*))$/.exec(l.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ tag: m[1]!, version: m[2]! }));
  tags.sort((a, b) => compareVersions(b.version, a.version));
  return tags[0]?.tag;
}
