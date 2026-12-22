// Small invented files for the tests: the smallest content that is still whole.
import { crc32, deflateSync } from "node:zlib";

function chunk(kind: string, data: Buffer) {
  const named = Buffer.concat([Buffer.from(kind, "latin1"), data]);
  const part = Buffer.alloc(named.length + 8);
  part.writeUInt32BE(data.length, 0);
  named.copy(part, 4);
  part.writeUInt32BE(crc32(named), named.length + 4);
  return part;
}

/** A real, grey picture that every program opens. */
export function png(width: number, height: number): Buffer {
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.alloc((Math.ceil(width / 8) + 1) * Math.min(height, 2_000)))), chunk("IEND", Buffer.alloc(0))]);
}

export function gif(width: number, height: number): Buffer {
  return Buffer.concat([Buffer.from("GIF89a", "latin1"), Buffer.from([width & 255, width >> 8, height & 255, height >> 8, 0, 0, 0]),
    Buffer.from(";", "latin1")]);
}

export const pdf = (text = "") => Buffer.from(`%PDF-1.7\n${text}\n%%EOF\n`);

/** `turn` is the note of a phone: 6 means that the photo is stored on its side. */
export function jpeg(width: number, height: number, { turn = 1, littleEndian = true } = {}): Buffer {
  const notes = Buffer.alloc(32);
  notes.write("Exif\0\0", 0, "latin1");
  notes.write(littleEndian ? "II*\0" : "MM\0*", 6, "latin1");
  const short = (value: number, at: number) => littleEndian ? notes.writeUInt16LE(value, at) : notes.writeUInt16BE(value, at);
  if (littleEndian) notes.writeUInt32LE(8, 10);
  else notes.writeUInt32BE(8, 10);
  short(1, 14);
  short(0x0112, 16);
  short(3, 18);
  short(turn, 24);
  const part = (kind: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, kind, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
  const frame = Buffer.from([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), part(0xe1, notes), part(0xc0, frame),
    part(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([1, 2, 3, 0xff, 0xd9])]);
}
