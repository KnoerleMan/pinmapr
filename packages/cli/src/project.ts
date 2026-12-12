import { basename, dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { devicePath, validateBoard, type ValidationResult } from '@pinmapr/core';
import { CliError, displayPath, findProjectRoot, readText, type CliIO } from './io';

export interface Project {
  boardPath: string;
  /** Board path as shown in diagnostics (relative to cwd). */
  boardFile: string;
  boardText: string;
  root: string;
  deviceText: string | undefined;
  result: ValidationResult;
}

export interface ProjectOptions {
  root?: string | undefined;
  config?: string | undefined;
}

export function loadProject(io: CliIO, board: string, options: ProjectOptions = {}): Project {
  const boardPath = resolve(io.cwd, board);
  const boardText = readText(boardPath);
  if (boardText === undefined) throw new CliError(`Board file not found: ${board}`, 2);
  const root = options.root ? resolve(io.cwd, options.root) : findProjectRoot(dirname(boardPath));
  const configPath = options.config ? resolve(io.cwd, options.config) : join(root, 'pinmapr.config.yaml');
  const configText = readText(configPath);
  if (options.config && configText === undefined)
    throw new CliError(`Config file not found: ${options.config}`, 2);

  const boardFile = displayPath(io.cwd, boardPath);
  const deviceText = readDeviceFor(root, boardText);
  const result = validateBoard({
    boardText,
    boardFile,
    deviceText,
    configText,
    configFile: displayPath(io.cwd, configPath),
  });
  return { boardPath, boardFile, boardText, root, deviceText, result };
}

export const boardBaseName = (p: Project) => basename(p.boardPath);

/** Content of the vendored device file the board refers to, if the part can be read. */
function readDeviceFor(root: string, boardText: string): string | undefined {
  let part: unknown;
  try {
    part = (parse(boardText) as { device?: { part?: unknown } } | null)?.device?.part;
  } catch {
    return undefined;
  }
  return typeof part === 'string' && /^[A-Za-z0-9_.-]+$/.test(part)
    ? readText(join(root, devicePath(part)))
    : undefined;
}
