// Runs the cases of a screen check one after another. Each case is logged when it ends and has a time limit, because
// some waits of a browser check have none of their own: Chrome answers no page.evaluate while a page load is held.

/** Rejects when the work takes longer. The work itself goes on: whoever calls this must end it. */
export async function within(seconds, what, work) {
  let timer;
  const late = new Promise((_, fail) => { timer = setTimeout(() => fail(Object.assign(new Error(`${what}: no answer in ${seconds}s`), { late: true })), seconds * 1000); });
  try { return await Promise.race([work, late]); }
  finally { clearTimeout(timer); }
}

/**
 * SOUQAK_CASES, a regular expression, runs only the cases with such a title, and says so.
 * `total` is for all cases together, so that many slow failures end with a report and not with a kill from outside.
 */
export function createCases({ seconds = 45, total = 330, only = process.env.SOUQAK_CASES, log = console.log } = {}) {
  const began = Date.now(), failures = [], wanted = only ? new RegExp(only) : null;
  let ran = 0, skipped = 0;
  const fail = text => { failures.push(text); log(`FAIL ${text}`); };
  return {
    failures, fail,
    /** Answers false when the case hung or no time is left: then its page cannot be used any more. */
    async run(title, work, { release = () => {}, abandon = async () => {} } = {}) {
      if (wanted && !wanted.test(title)) { skipped++; return true; }
      const left = total - (Date.now() - began) / 1000;
      if (left <= 0) { fail(`${title}: not run, the ${total}s for all cases are over`); return false; }
      const start = Date.now(), took = () => `${Date.now() - start}ms`;
      ran++;
      const working = Promise.resolve().then(work);
      working.catch(() => {});
      try {
        await within(Math.min(seconds, Math.ceil(left)), title, working);
        log(`ok   ${title} ${took()}`);
        return true;
      } catch (error) {
        fail(`${title} ${took()}: ${String(error?.message ?? error).split("\n")[0]}`);
        if (!error?.late) return true;
        // Closing the page ends what the case waits for, and its own finally then puts the data back.
        release();
        await within(10, "closing the page", abandon()).catch(problem => fail(`${title}: ${problem.message}`));
        await within(10, "cleaning up", working.catch(() => {})).catch(problem => fail(`${title}: ${problem.message}`));
        return false;
      } finally { release(); }
    },
    /** Throws unless something ran and all of it passed. */
    end() {
      log(`${ran} cases ran, ${failures.length} failures${wanted ? `, ONLY ${wanted}, ${skipped} left out` : ""}, ${Math.round((Date.now() - began) / 1000)}s`);
      if (!ran) throw new Error("No case ran");
      if (failures.length) throw new Error(`${failures.length} failures:\n${failures.join("\n")}`);
    },
  };
}
