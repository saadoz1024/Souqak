import { createLocalSavedItemsReader } from "./local-saved-items.ts";

type SavedItemsReader = ReturnType<typeof createLocalSavedItemsReader>;
type SavedItems = NonNullable<Awaited<ReturnType<SavedItemsReader>>>;

export type LocalSavedItemsMountState =
  | { status: "hidden" }
  | { status: "denied" }
  | { status: "error" }
  | { status: "empty" }
  | { status: "ready"; items: SavedItems };

// Call per request on the server with the current shopper session.
export function createLocalSavedItemsMount(binding: Parameters<typeof createLocalSavedItemsReader>[0]) {
  const readSavedItems = createLocalSavedItemsReader(binding);

  return async (
    headers: Pick<Headers, "get">,
    session: string | null | undefined,
  ): Promise<LocalSavedItemsMountState> => {
    try {
      const items = await readSavedItems(headers, session);
      if (items === null) return { status: "hidden" };
      if (items.length === 0) return { status: "empty" };
      return { status: "ready", items };
    } catch (error) {
      if (error instanceof Error && error.message === "Denied") {
        return { status: "denied" };
      }
      return { status: "error" };
    }
  };
}
