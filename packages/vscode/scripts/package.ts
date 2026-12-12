// Packages the extension as a VSIX without @vscode/vsce (which pulls in native modules; see ADR 0017).
// A VSIX is a zip with `extension.vsixmanifest`, `[Content_Types].xml` and the extension under
// `extension/`. Output: dist/pinmapr-vscode-<version>.vsix (deterministic: sorted entries, fixed times).
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { zipSync, type Zippable } from 'fflate';

const pkgDir = join(import.meta.dirname, '..');
const repoRoot = join(pkgDir, '..', '..');
const FIXED_TIME = new Date('1980-01-01T00:00:00Z');

interface Manifest {
  name: string;
  displayName: string;
  description: string;
  version: string;
  publisher: string;
  engines: { vscode: string };
  categories: string[];
  keywords?: string[];
  repository?: { url: string };
  [key: string]: unknown;
}

function run(cmd: string, args: string[], cwd: string): void {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function vsixManifest(m: Manifest): string {
  const props: [string, string][] = [
    ['Microsoft.VisualStudio.Code.Engine', m.engines.vscode],
    ['Microsoft.VisualStudio.Code.ExtensionDependencies', ''],
    ['Microsoft.VisualStudio.Code.ExtensionPack', ''],
    ['Microsoft.VisualStudio.Code.ExtensionKind', 'workspace'],
    ['Microsoft.VisualStudio.Code.LocalizedLanguages', ''],
    ['Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown', 'true'],
  ];
  if (m.repository?.url) props.push(['Microsoft.VisualStudio.Services.Links.Source', m.repository.url]);
  return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(m.name)}" Version="${xml(m.version)}" Publisher="${xml(m.publisher)}" />
    <DisplayName>${xml(m.displayName)}</DisplayName>
    <Description xml:space="preserve">${xml(m.description)}</Description>
    <Tags>${xml((m.keywords ?? []).join(','))}</Tags>
    <Categories>${xml(m.categories.join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
${props.map(([id, v]) => `      <Property Id="${id}" Value="${xml(v)}" />`).join('\n')}
    </Properties>
    <License>extension/LICENSE.txt</License>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
  </Assets>
</PackageManifest>
`;
}

const CONTENT_TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.cjs': 'application/javascript',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.ttf': 'font/ttf',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.vsixmanifest': 'text/xml',
};

function filesBelow(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const p = join(dir, name);
      return statSync(p).isDirectory() ? filesBelow(p) : [p];
    });
}

if (!process.argv.includes('--no-build')) {
  run('pnpm', ['--filter', '@pinmapr/webview', 'exec', 'tsx', 'scripts/build.ts', '--production'], repoRoot);
  run('pnpm', ['exec', 'tsx', 'scripts/build.ts', '--production'], pkgDir);
}

const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as Manifest;
// The bundle contains everything: no dependencies, no build scripts in the installed manifest.
const installed: Record<string, unknown> = { ...manifest };
for (const key of ['dependencies', 'devDependencies', 'scripts', 'private', 'type']) delete installed[key];

const encode = (s: string) => new TextEncoder().encode(s);
const entries: Record<string, Uint8Array> = {
  'extension/package.json': encode(JSON.stringify(installed, null, 2) + '\n'),
  'extension/README.md': readFileSync(join(pkgDir, 'README.md')),
  'extension/LICENSE.txt': readFileSync(join(repoRoot, 'LICENSE')),
  'extension.vsixmanifest': encode(vsixManifest(manifest)),
};
for (const f of filesBelow(join(pkgDir, 'dist'))) {
  const rel = relative(pkgDir, f).split('\\').join('/');
  if (f.endsWith('.map') || f.endsWith('.vsix')) continue;
  entries[`extension/${rel}`] = readFileSync(f);
}
const types = [...new Set(Object.keys(entries).map((p) => extname(p)))].sort();
entries['[Content_Types].xml'] = encode(
  `<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    types
      .map(
        (e) => `<Default Extension="${e}" ContentType="${CONTENT_TYPES[e] ?? 'application/octet-stream'}"/>`,
      )
      .join('') +
    `</Types>\n`,
);
const zippable: Zippable = {};
for (const name of Object.keys(entries).sort())
  zippable[name] = [entries[name]!, { mtime: FIXED_TIME, level: 9 }];
const out = join(pkgDir, 'dist', `${manifest.name}-${manifest.version}.vsix`);
writeFileSync(out, zipSync(zippable));
console.log(
  `${relative(repoRoot, out)}: ${Object.keys(entries).length} files, ${(statSync(out).size / 1024).toFixed(0)} KiB`,
);
