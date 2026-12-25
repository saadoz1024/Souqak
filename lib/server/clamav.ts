// Looks for viruses with ClamAV (clamd) over TCP. Server only.
//
// clamd neither encrypts nor asks who is calling, so SOUQAK_CLAMAV must be an address in our own network.
// Its StreamMaxLength, MaxFileSize and MaxScanSize must stay above the largest file (32 MB), and AlertExceedsMax
// must be yes: without it clamd also says "OK" to a file that it stopped reading at one of its limits, such as a
// small PDF that unpacks to more than MaxFileSize. tests/storage-docker.mjs checks both.
import { once } from "node:events";
import { connect } from "node:net";
import type { VirusScanner } from "./file-store.ts";
import { wrongSetting, type ScannerSettings } from "./integrations.ts";

// The file keeps waiting after any of these. scanWaitingFiles() logs only the name.
const failure = (name: "ScannerUnreachable" | "ScannerFailed", message: string) =>
  Object.assign(new Error(message), { name });

/** `scanMs` is for the whole scan, with sending. */
export function createClamav({ address }: ScannerSettings, { connectMs = 5_000, scanMs = 50_000 } = {}): VirusScanner {
  const [, name, number] = /^([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\]):(\d{1,5})$/.exec(address) ?? [];
  const port = Number(number);
  if (!name || port < 1 || port > 65_535) throw wrongSetting("SOUQAK_CLAMAV", "must be a name and a port, such as clamav:3310");
  const host = name.replace(/^\[|\]$/g, "");

  return Object.freeze({
    async scan(content: ReadableStream<Uint8Array>): Promise<"clean" | "refused"> {
      const reader = content.getReader();
      const socket = connect({ host, port });
      let sent = false;
      let clock: NodeJS.Timeout | undefined;
      let connecting: NodeJS.Timeout | undefined;

      // One answer, which ends with a zero byte.
      const answer = new Promise<string>((resolve, reject) => {
        const unreachable = (why: unknown) => reject(failure("ScannerUnreachable", `The virus scanner did not answer: ${why}`));
        let text = "";
        socket.setEncoding("latin1");
        socket.on("data", part => {
          text += part;
          const end = text.indexOf("\0");
          if (end >= 0) resolve(text.slice(0, end));
          else if (text.length > 4_096) unreachable("not ClamAV");
        });
        socket.on("error", (error: NodeJS.ErrnoException) => unreachable(error.code ?? error.name));
        socket.on("close", () => unreachable("closed"));
        socket.on("connect", () => clearTimeout(connecting));
        connecting = setTimeout(unreachable, connectMs, "no connection");
        clock = setTimeout(unreachable, scanMs, "too slow");
      });

      async function send() {
        socket.write("zINSTREAM\0");
        for (;;) {
          const { done, value } = await reader.read();
          // A length of zero would end the stream.
          if (!done && !value.length) continue;
          const length = Buffer.alloc(4);
          length.writeUInt32BE(done ? 0 : value.length);
          if (done) {
            sent = true;
            socket.write(length);
            return answer;
          }
          socket.write(length);
          if (!socket.write(value)) await once(socket, "drain");
        }
      }

      try {
        // clamd can answer before it has everything, when the stream is too long for it.
        const text = await Promise.race([answer, send()]);
        if (sent && text === "stream: OK") return "clean";
        if (sent && /^stream: .+ FOUND$/.test(text)) return "refused";
        // Without the text: neither clean nor refused, so nobody may open the file.
        throw failure("ScannerFailed", text.includes("size limit exceeded")
          ? "The file is longer than the virus scanner takes (StreamMaxLength)" : "The virus scanner could not scan the file");
      } finally {
        clearTimeout(connecting);
        clearTimeout(clock);
        socket.destroy();
        // Also ends a read that still waits.
        reader.cancel().catch(() => {});
      }
    },
  });
}
