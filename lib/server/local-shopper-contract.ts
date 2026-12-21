export type LocalShopperIdentity = Readonly<{
  accountId: string;
  sessionGeneration: string;
  expiresAt: number;
}>;

export type LocalShopperMembership = Readonly<{
  accountId: string;
  tenantId: string;
  membershipId: string;
  role: "shopper";
  generation: string;
  expiresAt: number;
}>;

export type LocalShopperScope = Readonly<{
  action: string;
  parent: Readonly<{ kind: string; id: string }>;
}>;

export type LocalShopperGrant = LocalShopperScope & Readonly<{
  accountId: string;
  sessionGeneration: string;
  tenantId: string;
  membershipId: string;
  generation: string;
  revision: string;
  expiresAt: number;
  source: "fixture";
}>;

export type LocalShopperAuthorization = Readonly<{
  identity: LocalShopperIdentity;
  membership: LocalShopperMembership;
  grant: LocalShopperGrant;
}>;

export type LocalShopperDependencies = Readonly<{
  env: Readonly<Record<string, string | undefined>>;
  now(): number;
  resolveIdentity(request: Request): LocalShopperIdentity | null;
  resolveMembership(identity: LocalShopperIdentity): LocalShopperMembership | null;
  resolveGrant(membership: LocalShopperMembership, scope: LocalShopperScope): LocalShopperGrant | null;
}>;
