import { readLocalConversationAuthority } from "../../../lib/dashboard-server.ts";
import { createLocalConversationsPost } from "../../../lib/server/local-conversations.ts";

export const POST = createLocalConversationsPost(readLocalConversationAuthority);
