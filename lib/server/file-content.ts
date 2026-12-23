// What an uploaded file really is. The type the browser claims and the ending of the name are not
// believed: only the bytes count. Server only.

export type Content = Readonly<{ mediaType: string; width?: number; height?: number }>;

/** Why content is refused, as the screens translate it. */
export type Refused = "wrong_type" | "broken" | "too_many_pixels";

// A small copy of a picture needs memory for every pixel, however small its file is.
const mostPixels = 50_000_000;

const endings: Readonly<Record<string, readonly string[]>> = {
  "image/jpeg": ["jpg", "jpeg", "jpe", "jfif"],
  "image/png": ["png"],
  "image/gif": ["gif"],
  // An Illustrator file is a PDF inside when it was saved the usual way.
  "application/pdf": ["pdf", "ai"],
};

/** Extra bytes after the end are fine: phones add a short film or a depth map to their photos. */
export function inspect(bytes: Uint8Array): Content | Refused {
  const content = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = content.toString("latin1", 0, 8);
  if (start.startsWith("%PDF-")) {
    return content.includes("%%EOF") ? { mediaType: "application/pdf" } : "broken";
  }
  if (start.startsWith("\xff\xd8\xff")) return picture("image/jpeg", jpegSize(content));
  if (start === "\x89PNG\r\n\x1a\n") return picture("image/png", pngSize(content));
  if (/^GIF8[79]a/.test(start)) return picture("image/gif", gifSize(content));
  return "wrong_type";
}

type Size = readonly [width: number, height: number];

function picture(mediaType: string, size: Size | null): Content | Refused {
  if (!size || !size[0] || !size[1]) return "broken";
  const [width, height] = size;
  return width * height > mostPixels ? "too_many_pixels" : { mediaType, width, height };
}

function pngSize(content: Buffer): Size | null {
  // The first part is always the header. The last one is always the same, and says that the file is whole.
  if (content.toString("latin1", 12, 16) !== "IHDR" || !content.includes("IEND\xae\x42\x60\x82", 24, "latin1")) return null;
  return [content.readUInt32BE(16), content.readUInt32BE(20)];
}

function gifSize(content: Buffer): Size | null {
  return content.length < 14 ? null : [content.readUInt16LE(6), content.readUInt16LE(8)];
}

function jpegSize(content: Buffer): Size | null {
  let size: Size | null = null;
  let turned = false;
  // Each part: FF, its kind, then its length, which counts itself.
  for (let at = 2; at + 4 <= content.length;) {
    const kind = content[at + 1]!;
    if (content[at] !== 0xff) return null;
    if (kind === 0xff) {
      at += 1;
      continue;
    }
    const end = at + 2 + content.readUInt16BE(at + 2);
    if (end > content.length || end < at + 4) return null;
    // The picture itself starts here, and FF D9 ends it.
    if (kind === 0xda) return size && content.includes("\xff\xd9", end, "latin1") ? (turned ? [size[1], size[0]] : size) : null;
    if (kind === 0xe1) turned ||= liesOnItsSide(content.subarray(at + 4, end));
    // C0 to CF hold the size, except for the three that are tables.
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      if (end < at + 9) return null;
      size = [content.readUInt16BE(at + 7), content.readUInt16BE(at + 5)];
    }
    at = end;
  }
  return null;
}

// Phones store an upright photo on its side and note how to turn it. Browsers turn it, so the
// width and height that the screens need are the other way round.
function liesOnItsSide(part: Buffer): boolean {
  if (part.toString("latin1", 0, 6) !== "Exif\0\0") return false;
  const notes = part.subarray(6);
  if (notes.length < 8) return false;
  const little = notes.toString("latin1", 0, 2) === "II";
  const short = (at: number) => at + 2 > notes.length ? 0 : little ? notes.readUInt16LE(at) : notes.readUInt16BE(at);
  const first = little ? notes.readUInt32LE(4) : notes.readUInt32BE(4);
  for (let entry = 0; entry < short(first); entry += 1) {
    const at = first + 2 + entry * 12;
    if (short(at) === 0x0112) return short(at + 8) >= 5 && short(at + 8) <= 8;
  }
  return false;
}

/** A name that is safe to show, to store and to save, with an ending that fits the content. */
export function cleanName(given: string, mediaType: string): string {
  const name = given.normalize("NFC")
    // Characters that are invisible or turn the reading direction can make "exe" look like "pdf".
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, "")
    // Some browsers send the whole path.
    .replace(/^.*[/\\]/, "").trim();
  const dot = name.lastIndexOf(".");
  const ending = dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  const allowed = endings[mediaType]!;
  const fits = allowed.includes(ending);
  // Cut by character, so that an emoji is never cut in half.
  const stem = [...(fits ? name.slice(0, dot) : name)].slice(0, 200).join("").trim();
  return `${stem || "file"}.${fits ? name.slice(dot + 1) : allowed[0]}`;
}
