import {
  authorizeLocalShopper, localShopperDenied, localShopperResponse, sameLocalShopperAuthorization,
} from "./local-shopper-authority.ts";
import type {
  LocalShopperAuthorization, LocalShopperDependencies, LocalShopperIdentity, LocalShopperScope,
} from "./local-shopper-contract.ts";

export type LocalShopperOrderReader = (authority: LocalShopperAuthorization) => Promise<unknown>;

export function localShopperReadMethodDenied() {
  return localShopperResponse(405, { error: "method-not-allowed" });
}

export function localShopperRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

export function localShopperOwns(record: Record<string, unknown>, access: LocalShopperAuthorization) {
  return record.source === "fixture" && record.accountId === access.identity.accountId
    && record.tenantId === access.membership.tenantId;
}

export async function readLocalShopperRecord(request: Request, deps: LocalShopperDependencies,
  selectScope: (identity: LocalShopperIdentity) => LocalShopperScope, reader: LocalShopperOrderReader,
  project: (value: unknown, access: LocalShopperAuthorization) => Response): Promise<Response> {
  if (request.method !== "GET") return localShopperReadMethodDenied();
  const access = authorizeLocalShopper(request, deps, selectScope);
  if (!access) return localShopperDenied();

  let response: Response;
  try {
    response = project(await reader(access), access);
  } catch {
    response = localShopperResponse(503, { error: "unavailable" });
  }

  const current = authorizeLocalShopper(request, deps, selectScope);
  return current && sameLocalShopperAuthorization(access, current) ? response : localShopperDenied();
}
