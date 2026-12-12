import { unzipSync } from 'fflate';
import { parse } from 'yaml';
import type { Pack, PackDevice } from '@pinmapr/model';
import { deviceSha256, integrityOf, parseDevice } from './device';
import { editBoard } from './edit';

/** A data pack, read from a folder or a zip. File access is injected so this stays pure. */
export interface PackSource {
  /** Where the pack came from (folder or zip), for messages. */
  location: string;
  pack: Pack;
  /** Read a file of the pack by its path relative to `pack.yaml`. */
  read: (file: string) => string | undefined;
}

export class PackError extends Error {}

export const packRef = (pack: Pack) => `${pack.name}@${pack.version}`;

export function packFromReader(
  location: string,
  read: (file: string) => string | undefined,
): PackSource | undefined {
  const text = read('pack.yaml');
  if (text === undefined) return undefined;
  let pack: Pack;
  try {
    pack = parse(text) as Pack;
  } catch (e) {
    throw new PackError(`${location}: pack.yaml is not valid YAML (${(e as Error).message}).`);
  }
  if (!pack || typeof pack.name !== 'string' || !Array.isArray(pack.devices)) {
    throw new PackError(`${location}: pack.yaml is not a PinmapR data pack.`);
  }
  return { location, pack, read };
}

/** Packs in a zip (release asset): `pack.yaml` at the root or in one top-level folder per pack. */
export function packsFromZip(bytes: Uint8Array, location: string): PackSource[] {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch (e) {
    throw new PackError(`${location} is not a valid zip file (${(e as Error).message}).`);
  }
  const decoder = new TextDecoder();
  return Object.keys(entries)
    .filter((name) => name === 'pack.yaml' || name.endsWith('/pack.yaml'))
    .sort()
    .flatMap((manifest) => {
      const prefix = manifest.slice(0, -'pack.yaml'.length);
      const source = packFromReader(`${location}:${prefix}`, (file) => {
        const data = entries[prefix + file];
        return data ? decoder.decode(data) : undefined;
      });
      return source ? [source] : [];
    });
}

export interface PackDeviceHit {
  source: PackSource;
  entry: PackDevice;
}

/** Every device of the given packs, in pack order. */
export const packDevices = (packs: readonly PackSource[]): PackDeviceHit[] =>
  packs.flatMap((source) => source.pack.devices.map((entry) => ({ source, entry })));

export function findPackDevice(packs: readonly PackSource[], part: string): PackDeviceHit {
  const hit = packDevices(packs).find((x) => x.entry.part.toLowerCase() === part.toLowerCase());
  if (!hit) {
    throw new PackError(
      `${part} is not in any data pack (${packs.map((p) => p.pack.name).join(', ') || 'none found'}).`,
    );
  }
  return hit;
}

export interface VendoredDevice {
  part: string;
  /** Device file content, exactly as in the pack. */
  text: string;
  packRef: string;
  integrity: string;
}

/** Read and check a device file from a pack (sha256 from `pack.yaml`, device schema). */
export function readPackDevice(hit: PackDeviceHit): VendoredDevice {
  const text = hit.source.read(hit.entry.file);
  if (text === undefined)
    throw new PackError(`${hit.entry.file} is missing in pack ${hit.source.pack.name}.`);
  if (deviceSha256(text) !== hit.entry.sha256) {
    throw new PackError(
      `${hit.entry.file} does not match the sha256 in ${hit.source.pack.name}/pack.yaml; the pack is corrupt.`,
    );
  }
  parseDevice(text, hit.entry.file);
  return { part: hit.entry.part, text, packRef: packRef(hit.source.pack), integrity: integrityOf(text) };
}

/** Find the pack that contains exactly this device file (by sha256). */
export function packOfDeviceText(packs: readonly PackSource[], deviceText: string): PackSource | undefined {
  const hash = deviceSha256(deviceText);
  return packs.find((p) => p.pack.devices.some((d) => d.sha256 === hash));
}

/** Point a board at a vendored device: targeted edits of `device.pack` and `device.integrity`. */
export function updateBoardDevice(boardText: string, device: VendoredDevice): string {
  let text = editBoard(boardText, { op: 'setDevice', field: 'pack', value: device.packRef }).text;
  text = editBoard(text, { op: 'setDevice', field: 'integrity', value: device.integrity }).text;
  return text;
}
