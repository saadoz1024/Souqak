import { answerMessages } from "../../../lib/server/messages.ts";

export const runtime = "nodejs";

const messages = (request: Request) => answerMessages(request);

export { messages as GET, messages as POST };
