import {
  commandAppearance,
  getAppearance,
} from "../../../../../lib/server/appearance";

type Context = { params: Promise<{ store: string }> };

export async function GET(request: Request, { params }: Context) {
  return getAppearance(request, (await params).store);
}

export async function POST(request: Request, { params }: Context) {
  return commandAppearance(request, (await params).store);
}
