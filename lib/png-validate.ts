// Full PNG check, for images about to be decoded on the server.
import "server-only";
import { inflateSync } from "zlib";
import { readPngSize } from "@/lib/png";

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }; // by colour type

/**
 * True if the chunks are whole and the pixel data has exactly the expected size.
 * pdf-lib's decoder never returns on a truncated PNG, which would hang the
 * server, so nothing may reach it without passing here. Interlaced images are
 * refused; signatures come from a browser canvas, which never makes them.
 */
export function isIntactPng(bytes: Uint8Array): boolean {
  const size = readPngSize(bytes);
  if (!size || bytes.length < 33) return false;
  const [bitDepth, colourType, , , interlace] = bytes.subarray(24, 29);
  const channels = CHANNELS[colourType];
  if (!channels || ![1, 2, 4, 8, 16].includes(bitDepth) || interlace !== 0) return false;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pixelData: Uint8Array[] = [];
  let ended = false;
  for (let pos = 8; !ended; ) {
    if (pos + 12 > bytes.length) return false;
    const length = view.getUint32(pos);
    const next = pos + 12 + length; // length, type, data, CRC
    if (next > bytes.length) return false;
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (type === "IDAT") pixelData.push(bytes.subarray(pos + 8, pos + 8 + length));
    ended = type === "IEND";
    pos = next;
  }

  // Each row is one filter byte plus the packed pixels.
  const expected = size.height * (1 + Math.ceil((size.width * channels * bitDepth) / 8));
  try {
    return inflateSync(Buffer.concat(pixelData), { maxOutputLength: expected }).length === expected;
  } catch {
    return false;
  }
}
