import { answerMessages } from "../../../../lib/server/messages.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ conversation: string }> };

const conversation = async (request: Request, { params }: Context) =>
  answerMessages(request, (await params).conversation);

export { conversation as GET, conversation as POST, conversation as PATCH };
