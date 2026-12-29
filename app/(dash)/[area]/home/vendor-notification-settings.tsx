"use client";

import { useRef, useState } from "react";
import { changesOf, draftOf, timeProblem, type Draft } from "../../../../lib/notification-draft";
import type { Settings } from "../../../../lib/server/notifications";
import { FactoryProtected } from "./factory-protected-request";
import { VendorNotificationSettingsForm, type SaveState } from "./vendor-notification-settings-form";

/** Sends only what changed, with the revision the person was looking at. "left": the page is opened for nobody now. */
async function save(saved: Settings, draft: Draft, accountId: string): Promise<Settings | "left" | SaveState> {
  let response: Response;
  let body: { result?: Settings; error?: string };
  try {
    response = await fetch("/api/notifications/settings", {
      method: "POST",
      // The header is accountHeader of lib/server/request.ts, so that another account in this browser is never changed.
      headers: { "Content-Type": "application/json", "x-souqak-account": accountId },
      body: JSON.stringify({ revision: saved.revision, ...changesOf(saved, draft) }),
    });
    body = await response.json();
  } catch {
    // It may have been saved before the connection broke.
    return "unconfirmed";
  }
  if (response.ok && body.result) return body.result;
  if (response.status === 401 || response.status === 403 || body.error === "other_account") return "left";
  return body.error === "stale" || body.error === "unconfirmed" ? body.error : "failed";
}

/** Keeps what the person chose while FactoryProtected takes the form away to check the session. */
export function VendorNotificationSettings({ lang, settings, accountId }: {
  lang: "ar" | "en";
  settings: Settings;
  accountId: string;
}) {
  const [saved, setSaved] = useState(settings);
  const [draft, setDraft] = useState(() => draftOf(settings));
  const [state, setState] = useState<SaveState>("idle");
  const sending = useRef(false);

  async function send() {
    if (sending.current || timeProblem(draft) || !Object.keys(changesOf(saved, draft)).length) return;
    sending.current = true;
    setState("saving");
    const answer = await save(saved, draft, accountId);
    sending.current = false;
    if (answer === "left") return location.reload();
    if (typeof answer === "string") return setState(answer);
    // The service answers with every kind. This page has only the ones a vendor is shown.
    const next = { ...answer, kinds: answer.kinds.filter(({ kind }) => kind in draft.kinds) };
    setSaved(next);
    setDraft(now => now === draft ? draftOf(next) : now);
    setState("saved");
  }

  return <FactoryProtected>
    <VendorNotificationSettingsForm lang={lang} saved={saved} draft={draft} state={state} onSave={() => void send()}
      onReload={() => location.reload()} onDraftChange={next => {
        setDraft(next);
        setState(now => now === "saved" || now === "failed" ? "idle" : now);
      }} />
  </FactoryProtected>;
}
