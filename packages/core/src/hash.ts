import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/** sha256 as lowercase hex. Strings are hashed as UTF-8. Pure JS: runs in Node, Bun, VS Code and browsers. */
export function sha256Hex(data: string | Uint8Array): string {
  return bytesToHex(sha256(typeof data === 'string' ? utf8ToBytes(data) : data));
}

/** Hash several named inputs in a stable way (sorted by name, length-prefixed). */
export function hashInputs(inputs: Record<string, string>): string {
  const parts = Object.keys(inputs)
    .sort()
    .map((k) => `${k}\n${inputs[k]!.length}\n${inputs[k]}\n`);
  return `sha256:${sha256Hex(parts.join(''))}`;
}
