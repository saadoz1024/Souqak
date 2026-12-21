export function localConversationsHost(
  enabled: string | undefined,
  origin: string | undefined,
  host: string | null,
  hosted: boolean,
) {
  if (enabled !== "1" || hosted || !origin) return false;
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(origin)?.[1];
  return (
    !!port &&
    port !== "80" &&
    Number(port) <= 65535 &&
    host === `127.0.0.1:${port}`
  );
}
