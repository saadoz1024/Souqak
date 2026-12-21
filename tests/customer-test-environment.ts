import type { TestContext } from "node:test";

export function useLocalCustomerTestEnvironment(t: TestContext, shopper = false) {
  const settings: Record<string, string | undefined> = {
    // Exercise the mounted handlers with a loopback environment even when Node runs in CI.
    CI: undefined,
    SOUQAK_LOCAL_CUSTOMER_TEST: "1",
  };
  if (shopper) settings.SOUQAK_LOCAL_SHOPPER = "1";

  for (const [key, value] of Object.entries(settings)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
