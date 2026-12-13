// Serves the built webview outside VS Code with a dark VS Code-like theme and real board data from the
// example, for screenshots (README, review guide) and browser tests. The host side is simulated: posted
// messages are recorded in `window.__posted`.
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { validateBoard } from '@pinmapr/core';
import { boardState, deviceView } from '../../vscode/src/editor/state';

const pkgDir = join(import.meta.dirname, '..');
const repoRoot = join(pkgDir, '..', '..');

export const THEME: Record<string, string> = {
  'font-family': 'system-ui, "Segoe UI", sans-serif',
  'font-size': '13px',
  foreground: '#cccccc',
  descriptionForeground: '#9d9d9d',
  disabledForeground: '#6e7681',
  errorForeground: '#f85149',
  focusBorder: '#0078d4',
  'editor-background': '#1f1f1f',
  'editor-foreground': '#cccccc',
  'editorGroup-border': '#ffffff17',
  'editorWidget-background': '#202020',
  'editorWidget-border': '#454545',
  'editorWarning-foreground': '#cca700',
  'list-hoverBackground': '#2a2d2e',
  'list-activeSelectionBackground': '#04395e',
  'list-activeSelectionForeground': '#ffffff',
  'textLink-foreground': '#4daafc',
  'input-background': '#313131',
  'input-foreground': '#cccccc',
  'input-border': '#3c3c3c',
  'input-placeholderForeground': '#989898',
  'dropdown-background': '#313131',
  'dropdown-foreground': '#cccccc',
  'dropdown-border': '#3c3c3c',
  'dropdown-listBackground': '#1f1f1f',
  'button-background': '#0078d4',
  'button-foreground': '#ffffff',
  'button-hoverBackground': '#026ec1',
  'button-secondaryBackground': '#313131',
  'button-secondaryForeground': '#cccccc',
  'badge-background': '#616161',
  'badge-foreground': '#f8f8f8',
  'charts-blue': '#3794ff',
  'charts-red': '#f14c4c',
  'charts-orange': '#d18616',
  'charts-green': '#89d185',
  'charts-yellow': '#cca700',
  'testing-iconPassed': '#73c991',
  'list-focusOutline': '#0078d4',
  'settings-dropdownListBorder': '#454545',
  'quickInput-background': '#222222',
  'widget-shadow': '#0000005c',
};

/** VS Code "Light Modern"-like colours, to check the editor in a light theme. */
export const LIGHT_THEME: Record<string, string> = {
  ...THEME,
  foreground: '#3b3b3b',
  descriptionForeground: '#717171',
  disabledForeground: '#8f8f8f',
  errorForeground: '#e51400',
  focusBorder: '#005fb8',
  'editor-background': '#ffffff',
  'editor-foreground': '#3b3b3b',
  'editorGroup-border': '#e5e5e5',
  'editorWidget-background': '#f8f8f8',
  'editorWidget-border': '#c8c8c8',
  'sideBar-background': '#f8f8f8',
  'editorWarning-foreground': '#bf8803',
  'list-hoverBackground': '#f2f2f2',
  'list-activeSelectionBackground': '#e8e8e8',
  'list-activeSelectionForeground': '#000000',
  'textLink-foreground': '#005fb8',
  'input-background': '#ffffff',
  'input-foreground': '#3b3b3b',
  'input-border': '#cecece',
  'dropdown-background': '#ffffff',
  'dropdown-foreground': '#3b3b3b',
  'dropdown-border': '#cecece',
  'dropdown-listBackground': '#ffffff',
  'button-background': '#005fb8',
  'button-foreground': '#ffffff',
  'button-hoverBackground': '#0258a8',
  'button-secondaryBackground': '#e5e5e5',
  'button-secondaryForeground': '#3b3b3b',
  'badge-background': '#cccccc',
  'badge-foreground': '#3b3b3b',
  'testing-iconPassed': '#388a34',
  'toolbar-hoverBackground': '#b8b8b850',
  'icon-foreground': '#3b3b3b',
  'quickInput-background': '#f8f8f8',
  'settings-textInputBackground': '#ffffff',
  'settings-textInputForeground': '#3b3b3b',
  'settings-textInputBorder': '#cecece',
  'settings-dropdownBackground': '#ffffff',
  'settings-dropdownForeground': '#3b3b3b',
  'settings-dropdownBorder': '#cecece',
  'settings-checkboxBackground': '#f8f8f8',
};

export function exampleMessages(boardText?: string, part?: string): unknown[] {
  const dir = join(repoRoot, 'examples', 'sensorboard');
  let text = boardText ?? readFileSync(join(dir, 'sensorboard.pinmap.yaml'), 'utf8');
  let deviceText = readFileSync(join(dir, '.pinmapr', 'devices', 'STM32H743ZITx.json'), 'utf8');
  if (part) {
    // Another package of the family (layout checks); the board's integrity line is dropped.
    deviceText = readFileSync(join(repoRoot, 'data', 'stm32h7', 'devices', `${part}.json`), 'utf8');
    text = text.replace('STM32H743ZITx', part).replace(/\n {2}integrity: .*\n/, '\n');
  }
  const result = validateBoard({ boardText: text, boardFile: 'sensorboard.pinmap.yaml', deviceText });
  return [
    { type: 'device', device: deviceView(result.index!) },
    { type: 'state', state: boardState(result, 'sensorboard.pinmap.yaml', 1) },
  ];
}

const page = (messages: unknown[], theme: Record<string, string>) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<link href="codicon.css" rel="stylesheet" id="vscode-codicon-stylesheet">
<link href="main.css" rel="stylesheet">
<style>html { ${Object.entries(theme)
  .map(([k, v]) => `--vscode-${k}: ${v};`)
  .join(' ')} } body { background: var(--vscode-editor-background); margin: 0; }</style>
<script>
  window.__posted = [];
  window.acquireVsCodeApi = () => ({ postMessage: (m) => window.__posted.push(m) });
  window.__send = (m) => window.postMessage(m, '*');
  window.addEventListener('load', () => { for (const m of ${JSON.stringify(messages)}) window.__send(m); });
</script>
</head><body><div id="app"></div><script type="module" src="main.js"></script></body></html>`;

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.ttf': 'font/ttf',
  '.html': 'text/html',
};

/** Start the harness on a free port. */
export async function startHarness(
  messages = exampleMessages(),
  theme: Record<string, string> = THEME,
): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]!;
    if (path === '/' || path === '/index.html') {
      res.setHeader('Content-Type', 'text/html');
      res.end(page(messages, theme));
      return;
    }
    try {
      const body = readFileSync(join(pkgDir, 'dist', path.replace(/^\/+/, '')));
      res.setHeader('Content-Type', TYPES[extname(path)] ?? 'application/octet-stream');
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`, server };
}
