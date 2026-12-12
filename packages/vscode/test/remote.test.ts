import { describe, expect, it } from 'vitest';
import { newestTag, packAssets, parseDataRepo } from '../src/remote-logic';

describe('remote data pack sources', () => {
  it('parses the dataRepo setting', () => {
    expect(parseDataRepo('acme/pinmapr')).toEqual({
      kind: 'github',
      owner: 'acme',
      repo: 'pinmapr',
      gitUrl: 'https://github.com/acme/pinmapr.git',
    });
    expect(parseDataRepo('https://github.com/acme/pinmapr.git')).toMatchObject({
      kind: 'github',
      owner: 'acme',
      repo: 'pinmapr',
    });
    expect(parseDataRepo('https://dev.azure.com/org/proj/_git/pinmapr')).toEqual({
      kind: 'git',
      url: 'https://dev.azure.com/org/proj/_git/pinmapr',
    });
    expect(parseDataRepo('  ')).toBeUndefined();
  });

  it('takes the pack assets of the newest published release', () => {
    const asset = (id: number, name: string) => ({ id, name });
    expect(
      packAssets([
        {
          tag_name: 'v3',
          draft: true,
          prerelease: false,
          assets: [asset(1, 'pinmapr-data-stm32h7-2027.02.0.zip')],
        },
        { tag_name: 'v2', draft: false, prerelease: false, assets: [asset(2, 'pinmapr-linux-x64')] },
        {
          tag_name: 'v1',
          draft: false,
          prerelease: false,
          assets: [asset(3, 'pinmapr-data-stm32h7-2026.12.0.zip'), asset(4, 'SHA256SUMS')],
        },
      ]),
    ).toEqual({ tag: 'v1', assets: [asset(3, 'pinmapr-data-stm32h7-2026.12.0.zip')] });
  });

  it('finds the newest version tag', () => {
    const out = [
      'abc\trefs/tags/v2026.9.0',
      'def\trefs/tags/v2026.12.0',
      'ghi\trefs/tags/nightly',
      'jkl\trefs/tags/v2026.10.1',
    ].join('\n');
    expect(newestTag(out)).toBe('v2026.12.0');
    expect(newestTag('')).toBeUndefined();
  });
});
