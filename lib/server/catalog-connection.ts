import { readPublicSnapshot } from "../persistent-catalog.ts";

type GuestPool = {
  query(sql: string): Promise<{ rows: readonly unknown[] }>;
  on(event: "error", handler: (error: Error) => void): unknown;
  end(): Promise<void>;
};

const settings = {
  user: "catalog_guest",
  database: "postgres",
  port: 5432,
  ssl: false,
  max: 1,
  connectionTimeoutMillis: 1000,
  statement_timeout: 2000,
  query_timeout: 3000,
  idleTimeoutMillis: 5000,
  options: "-c search_path=pg_catalog",
} as const;

/** Server composition only. Inject the private socket and pg.Pool factory once. */
export function createCatalogReader(
  socket: string,
  makePool: (config: typeof settings & { host: string }) => GuestPool,
) {
  if (!socket.startsWith("/") || socket.includes("\0")) throw new Error("Invalid catalog socket");
  const pool = makePool({ ...settings, host: socket });
  // pg evicts disconnected idle clients. Never log raw connection errors.
  pool.on("error", () => console.warn("Catalog connection lost"));
  let closing: Promise<void> | undefined;
  return Object.freeze({
    read() {
      return readPublicSnapshot(sql => pool.query(sql));
    },
    close() {
      return closing ??= pool.end();
    },
  });
}
