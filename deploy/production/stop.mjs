// Loaded before Next (see Dockerfile). After SIGTERM, Next waits without a limit until every connection has ended:
// for an answer that never comes, and for about 6 seconds after the last answer on a kept connection. Cloud Run
// kills the app 10 seconds after SIGTERM. So this ends it before that, with the code that Next would give.
const limitMs = 8_000;

for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130]]) {
  process.once(signal, () => {
    setTimeout(() => {
      console.error(`Stopped after ${limitMs / 1_000} seconds, although a connection was still open.`);
      process.exit(code);
    }, limitMs).unref();
  });
}
