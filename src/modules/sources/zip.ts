/**
 * Reads a zip's central directory without unpacking anything, so a .docx can be checked before a
 * parser inflates it (zip bombs, SEC-11). Returns null when the bytes aren't a readable zip.
 */
import { inflateRawSync } from "node:zlib";

export type ZipEntry = {
  name: string;
  /** What the header *claims* the entry unpacks to. A bomb lies here, so never trust it alone. */
  unpackedBytes: number;
  compressedBytes: number;
  /** 0 = stored, 8 = deflate. A .docx uses no others. */
  method: number;
  /** Offset of this entry's local header, where its data really starts. */
  offset: number;
};

export function zipEntries(bytes: Uint8Array): ZipEntry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: signature 0x06054b50, within the last 64 KiB + 22 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const names = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    entries.push({
      name: names.decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      unpackedBytes: view.getUint32(at + 24, true),
      compressedBytes: view.getUint32(at + 20, true),
      method: view.getUint16(at + 10, true),
      offset: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + extra;
  }
  return entries;
}

/**
 * What the entries really unpack to, giving up as soon as the total passes `cap` (PF-088).
 *
 * The sizes in the directory are the uploader's word, and a bomb under-declares them: a 10 MB
 * deflate entry can claim 10 bytes and expand to gigabytes. No arithmetic on the header catches
 * that — an attacker simply claims a believable number — so the only honest answer is to inflate
 * under a hard output cap and stop at it. Returns null when the zip is unreadable, uses a
 * compression method a .docx never uses, or goes over `cap`.
 */
export function unpackedBytesWithin(
  bytes: Uint8Array,
  entries: ZipEntry[],
  cap: number,
): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let total = 0;
  for (const entry of entries) {
    const at = entry.offset;
    if (at + 30 > bytes.length || view.getUint32(at, true) !== 0x04034b50) return null;
    // The local header carries its own name and extra lengths; the central ones can differ.
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const end = start + entry.compressedBytes;
    if (end > bytes.length) return null;
    const remaining = cap - total;
    if (remaining < 0) return null;
    if (entry.method === 0) {
      total += entry.compressedBytes;
    } else if (entry.method === 8) {
      try {
        // Throws once the output would pass the cap, so a bomb never gets to allocate.
        total += inflateRawSync(bytes.subarray(start, end), {
          maxOutputLength: remaining + 1,
        }).length;
      } catch {
        return null;
      }
    } else {
      return null;
    }
    if (total > cap) return null;
  }
  return total;
}
