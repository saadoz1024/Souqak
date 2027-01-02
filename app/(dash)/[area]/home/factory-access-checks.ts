type Decision = "allowed" | "failed" | "ended";
type AccessUpdate = "checking" | "ready" | "failed";

export function createFactoryAccessChecks({ verify, update, ended, isClosed }: {
  verify: () => Promise<Decision>;
  update: (access: AccessUpdate) => void;
  ended: () => void;
  isClosed?: () => boolean;
}) {
  let generation = 0;
  let pending: Promise<boolean> | null = null;
  let queued: PromiseWithResolvers<boolean> | null = null;

  function invalidate() {
    generation++;
    pending = null;
    queued?.resolve(false);
    queued = null;
  }

  function start(): Promise<boolean> {
    const issued = generation;
    const active = () => issued === generation && !isClosed?.();
    const current = verify().then(result => {
      if (!active()) return false;
      if (result === "ended") {
        queued?.resolve(false);
        queued = null;
        ended();
        return false;
      }
      // A new review move is waiting for a decision started after it.
      if (queued) return false;
      update(result === "allowed" ? "ready" : "failed");
      return result === "allowed";
    }).catch(() => {
      if (active() && !queued) update("failed");
      return false;
    }).finally(() => {
      if (pending !== current) return;
      pending = null;
      const next = queued;
      queued = null;
      if (next) next.resolve(active() ? start() : false);
    });
    pending = current;
    return current;
  }

  function recheck(hide = false, fresh = false): Promise<boolean> {
    if (isClosed?.()) return Promise.resolve(false);
    if (hide) update("checking");
    if (!pending) return start();
    if (!fresh) return pending;
    queued ??= Promise.withResolvers<boolean>();
    return queued.promise;
  }

  return { invalidate, recheck };
}
