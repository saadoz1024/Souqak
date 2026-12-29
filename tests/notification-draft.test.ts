import assert from "node:assert/strict";
import { test } from "node:test";
import { changesOf, draftOf, timeProblem } from "../lib/notification-draft.ts";
import type { Settings } from "../lib/server/notifications.ts";

const kind = "account.password.changed";
const saved: Settings = {
  revision: "4",
  quiet: false,
  quietFrom: "22:00",
  quietTo: "07:00",
  kinds: [{
    kind, area: "account", topic: "security",
    titleAr: "تغيّرت كلمة المرور", titleEn: "Password changed", important: true,
    fixed: ["on", "email"], on: true, email: true, sms: false, push: false,
  }, {
    kind: "vendor.order.new", area: "vendor", topic: "orders",
    titleAr: "طلب جديد", titleEn: "New order", important: false,
    fixed: [], on: true, email: true, sms: false, push: false,
  }],
};

test("a draft sends only changed settings and can return to the saved values", () => {
  const before = structuredClone(saved);
  const draft = draftOf(saved);
  assert.deepEqual(changesOf(saved, draft), {});

  draft.quiet = true;
  draft.quietFrom = "23:00";
  draft.kinds[kind]!.sms = true;
  assert.deepEqual(changesOf(saved, draft),
    { quiet: true, quietFrom: "23:00", choices: { [kind]: { sms: true } } });
  assert.deepEqual(saved, before);

  draft.quiet = before.quiet;
  draft.quietFrom = before.quietFrom;
  draft.kinds[kind]!.sms = false;
  assert.deepEqual(changesOf(saved, draft), {});
});

test("a fixed channel is omitted while an editable channel of the same kind is sent", () => {
  const draft = draftOf(saved);
  draft.kinds[kind]!.email = false;
  assert.deepEqual(changesOf(saved, draft), {});
  draft.kinds[kind]!.sms = true;
  assert.deepEqual(changesOf(saved, draft), { choices: { [kind]: { sms: true } } });
});

test("quiet times must both be present and distinct even while quiet hours are off", () => {
  const draft = draftOf(saved);
  for (const quiet of [true, false]) {
    assert.equal(timeProblem({ ...draft, quiet, quietTo: draft.quietFrom }), "equal");
    assert.equal(timeProblem({ ...draft, quiet, quietFrom: "" }), "missing");
    assert.equal(timeProblem({ ...draft, quiet, quietTo: "" }), "missing");
    assert.equal(timeProblem({ ...draft, quiet, quietFrom: "22:00", quietTo: "07:00" }), null);
  }
});
