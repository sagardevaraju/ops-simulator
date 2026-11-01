/**
 * The two hashes the design names, using 32 bit integer math only.
 * MurmurHash3_x86_32 makes plant values and FNV 1a hashes the state.
 */

const C1 = 0xcc9e2d51;
const C2 = 0x1b873593;

function mixBlock(h: number, block: number): number {
  let k = Math.imul(block, C1);
  k = (k << 15) | (k >>> 17);
  k = Math.imul(k, C2);
  const next = h ^ k;
  return (Math.imul((next << 13) | (next >>> 19), 5) + 0xe6546b64) | 0;
}

function finalMix(h: number): number {
  let out = h;
  out ^= out >>> 16;
  out = Math.imul(out, 0x85ebca6b);
  out ^= out >>> 13;
  out = Math.imul(out, 0xc2b2ae35);
  out ^= out >>> 16;
  return out >>> 0;
}

/** Hashes whole 32 bit words as if written little endian, with no byte buffer and no tail block. */
export function murmur3Words(words: readonly number[], seed = 0): number {
  let h = seed | 0;
  for (const word of words) h = mixBlock(h, word);
  return finalMix(h ^ (words.length * 4));
}

/** The same hash over any bytes, so the standard published test values can check it. */
export function murmur3Bytes(bytes: Uint8Array, seed = 0): number {
  let h = seed | 0;
  const blocks = bytes.length >>> 2;
  for (let i = 0; i < blocks; i++) {
    const at = i * 4;
    const block = bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16) | (bytes[at + 3]! << 24);
    h = mixBlock(h, block);
  }
  let tail = 0;
  const rest = bytes.length & 3;
  const end = blocks * 4;
  if (rest === 3) tail ^= bytes[end + 2]! << 16;
  if (rest >= 2) tail ^= bytes[end + 1]! << 8;
  if (rest >= 1) {
    tail ^= bytes[end]!;
    tail = Math.imul(tail, C1);
    tail = (tail << 15) | (tail >>> 17);
    tail = Math.imul(tail, C2);
    h ^= tail;
  }
  return finalMix(h ^ bytes.length);
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** 32 bit FNV 1a over a list of little endian 32 bit integers. */
export function fnv1aWords(words: readonly number[]): number {
  let h = FNV_OFFSET;
  for (const word of words) {
    for (let shift = 0; shift < 32; shift += 8) {
      h ^= (word >>> shift) & 0xff;
      h = Math.imul(h, FNV_PRIME);
    }
  }
  return h >>> 0;
}
