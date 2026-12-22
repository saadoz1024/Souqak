import type { Database } from "./db.ts";
import { createDocumentService } from "./document-service.ts";
import type { Parent } from "./documents.ts";

type DocumentReader = Pick<ReturnType<typeof createDocumentService>, "read">;
type Metadata = NonNullable<Awaited<ReturnType<DocumentReader["read"]>>>;
type Selection = Readonly<{ session: string; generation: string }>;
type ResolveSelection = () => Selection | null | Promise<Selection | null>;
type Options = { enabled?: boolean; isCurrent?: (selection: Selection) => boolean };
type ServiceDependencies = Parameters<typeof createDocumentService>;
type Connect = Extract<ServiceDependencies[2], (accountId: string) => unknown>;
type AccountPool = { connect(): ReturnType<Connect> };

export function createDocumentMetadataRead(
  service: DocumentReader,
  options: Options = {},
) {
  const { enabled, isCurrent } = options;

  // The server supplies a request-scoped resolver for its existing session and selection.
  return async function readMetadata(
    resolveSelection: ResolveSelection,
    parent: Parent,
    id: string,
  ): Promise<Metadata | null> {
    if (enabled !== true || !isCurrent) return null;
    const selection = await resolveSelection();
    if (!selection) return null;
    const { session, generation } = selection;

    const metadata = await service.read(session, generation, parent, id);
    if (!metadata) return null;
    const current = await resolveSelection();
    if (current?.session !== session || current.generation !== generation || !isCurrent({ session, generation })) {
      return null;
    }
    const { id: documentId, mediaType, bytes } = metadata;
    return { id: documentId, mediaType, bytes };
  };
}

/** The application installs its trusted request-context resolver at composition. */
export function bindDocumentMetadataRead(
  service: DocumentReader,
  resolveSelection: ResolveSelection,
  options: Options = {},
) {
  const read = createDocumentMetadataRead(service, options);
  return (parent: Parent, id: string) => read(resolveSelection, parent, id);
}

/** Compose the synthetic server reader with its persisted selection, on the app's database or on
 * dedicated login pools. */
export function createPostgresDocumentMetadataRead({
  actor, memberships, poolForAccount, readTeam, resolveSelection, enabled,
}: {
  actor: ServiceDependencies[0];
  memberships: ServiceDependencies[1];
  poolForAccount: Database | ((accountId: string) => AccountPool | undefined);
  readTeam: ServiceDependencies[3];
  resolveSelection: ResolveSelection;
  enabled?: boolean;
}) {
  const connect = typeof poolForAccount !== "function" ? poolForAccount : (accountId: string) => {
    const pool = poolForAccount(accountId);
    if (!pool) throw new Error("Document reader pool unavailable");
    return pool.connect();
  };
  const service = createDocumentService(actor, memberships, connect, readTeam);
  return bindDocumentMetadataRead(service, resolveSelection, {
    enabled,
    isCurrent: ({ session, generation }) => actor.resolveSelection(session, generation) !== null,
  });
}
