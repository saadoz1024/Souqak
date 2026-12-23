// The page where a vendor sends the documents, and applying again after a refusal. Server only.
import type { DocumentsScreen } from "../vendor-documents.ts";
import { readApplication, saveApplication, startApplication, type Application } from "./applications.ts";
import { app, type App, type Person } from "./request.ts";
import type { Result } from "./service.ts";

const details = ["person", "activities", "store", "address"] as const;
/** Everything but the documents was entered. Without it the application cannot be sent. */
export const isRegistered = ({ steps }: Pick<Application, "steps">) => details.every(step => steps[step] !== undefined);

export async function documentsScreen(headers: Headers, open: () => Promise<App | null> = app): Promise<DocumentsScreen> {
  try {
    const running = await open();
    if (!running) return { kind: "closed" };
    const person = await running.who.person(headers);
    if (!person) return { kind: "signed_out" };
    const found = await readApplication(person);
    if (!found.ok) return { kind: found.code === "denied" ? "denied" : "failed" };
    const own = found.value;
    // Home says how it stands for somebody without an application, and after the approval.
    if (own?.kind !== "vendor" || own.status === "approved") return { kind: "home" };
    if (own.status === "submitted") return { kind: "sent" };
    if (own.status === "refused") return { kind: "refused", account: person.accountId, reason: own.reason };
    if (!isRegistered(own)) return { kind: "unfinished" };
    return { kind: "open", account: person.accountId, application: { id: own.id, revision: own.revision, reason: own.status === "more" ? own.reason : null } };
  } catch (error) {
    console.error("The page for documents could not be read:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}

/** Undoes the whole transaction and carries the answer out of it. */
class Undo extends Error {
  readonly answer: Result<Application>;
  constructor(answer: Result<Application>) { super("undone"); this.answer = answer; }
}

/** After a refusal: a new application with the details of the refused one, or nothing at all. The documents and pictures
 * stay with the refused one. A second press finds the new one and answers with that. */
export async function applyAgain(person: Person): Promise<Result<Application | null>> {
  try {
    return await person.transaction(async query => {
      const inside: Person = { ...person, query };
      const done = (answer: Result<Application>) => {
        if (!answer.ok) throw new Undo(answer);
        return answer.value;
      };
      const last = await readApplication(inside);
      if (!last.ok || last.value?.status !== "refused") return last;
      const { kind, steps } = last.value;
      let made = done(await startApplication(inside, kind));
      for (const step of details) {
        if (steps[step] === undefined) continue;
        const { logoId: _, coverId: __, ...value } = steps[step] as Record<string, unknown>;
        made = done(await saveApplication(inside, made.id, made.revision, step, Array.isArray(steps[step]) ? steps[step] : value));
      }
      return { ok: true, value: made };
    });
  } catch (error) {
    if (error instanceof Undo) return error.answer;
    throw error;
  }
}
