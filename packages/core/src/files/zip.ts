import { once } from 'node:events';
import { createDeflateRaw } from 'node:zlib';

// A streaming ZIP writer (S5-3), in a few dozen lines rather than a dependency: the full
// export can run to hundreds of megabytes, so each file is deflated and sent as it is read
// from the database, never held whole. Local headers carry bit 3 (sizes follow in a data
// descriptor), and the central directory is written at the end. Plain ZIP, not ZIP64: an
// export over 4 GB in one file is out of scope and said so in the manifest.

/** One file to put in the archive: its name and its bytes as they come. */
export interface ZipEntry {
  name: string;
  chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>;
  /** Set once the entry has been read: how many bytes went in. */
  onDone?: (bytesIn: number) => void;
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

function dosTime(d: Date): { time: number; date: number } {
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const date =
    ((Math.max(1980, d.getUTCFullYear()) - 1980) << 9) |
    ((d.getUTCMonth() + 1) << 5) |
    d.getUTCDate();
  return { time, date };
}

function u16(n: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, true);
  return b;
}
function u32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
}
function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * Yields the bytes of a ZIP archive holding the entries, in order, each deflated as it
 * streams. `at` is the time stamped on every file.
 */
export async function* zip(
  entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>,
  at = new Date(),
): AsyncGenerator<Uint8Array> {
  const stamp = dosTime(at);
  const central: Uint8Array[] = [];
  let offset = 0;
  let count = 0;
  const encoder = new TextEncoder();
  const emit = (b: Uint8Array) => {
    offset += b.length;
    return b;
  };

  for await (const entry of entries) {
    const name = encoder.encode(entry.name);
    const headerAt = offset;
    // Local file header: version 2.0, flag bit 3 (data descriptor) + bit 11 (UTF-8 names), deflate.
    yield emit(
      join([
        u32(0x04034b50),
        u16(20),
        u16(0x0808),
        u16(8),
        u16(stamp.time),
        u16(stamp.date),
        u32(0),
        u32(0),
        u32(0),
        u16(name.length),
        u16(0),
        name,
      ]),
    );
    const d = createDeflateRaw({ level: 6 });
    let crc = 0;
    let bytesIn = 0;
    let bytesOut = 0;
    // Feed the deflater from one side while reading its output from the other: a flush
    // callback alone never fires while nothing is reading, so the two run together.
    let pumpError: unknown;
    const pump = (async () => {
      try {
        for await (const chunk of entry.chunks) {
          if (chunk.length === 0) continue;
          crc = crc32(chunk, crc);
          bytesIn += chunk.length;
          if (!d.write(chunk)) await once(d, 'drain');
        }
        d.end();
      } catch (error) {
        pumpError = error;
        d.destroy(error as Error);
      }
    })();
    for await (const out of d as AsyncIterable<Buffer>) {
      bytesOut += out.length;
      yield emit(new Uint8Array(out));
    }
    await pump;
    if (pumpError)
      throw pumpError instanceof Error ? pumpError : new Error('The archive could not be written.');
    entry.onDone?.(bytesIn);
    // Data descriptor.
    yield emit(join([u32(0x08074b50), u32(crc), u32(bytesOut), u32(bytesIn)]));
    central.push(
      join([
        u32(0x02014b50),
        u16(20),
        u16(20),
        u16(0x0808),
        u16(8),
        u16(stamp.time),
        u16(stamp.date),
        u32(crc),
        u32(bytesOut),
        u32(bytesIn),
        u16(name.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(headerAt),
        name,
      ]),
    );
    count += 1;
  }

  const centralAt = offset;
  for (const c of central) yield emit(c);
  const centralSize = offset - centralAt;
  yield emit(
    join([
      u32(0x06054b50),
      u16(0),
      u16(0),
      u16(count),
      u16(count),
      u32(centralSize),
      u32(centralAt),
      u16(0),
    ]),
  );
}

/** One entry from a string or a list of strings (small files such as the manifest). */
export function* textChunks(parts: Iterable<string>): Generator<Uint8Array> {
  const encoder = new TextEncoder();
  for (const p of parts) yield encoder.encode(p);
}
