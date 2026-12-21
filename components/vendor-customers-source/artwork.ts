const shared = [
  "flag",
  "search",
  "bell",
  "cart",
  "home",
  "orders",
  "catalog",
  "suppliers",
  "investment",
  "factories",
  "digital",
  "side8",
  "side9",
  "side10",
  "side11",
  "side12",
  "logout",
] as const;

const customer = [
  "logo",
  "view",
  "more",
  "mail",
  "close",
  "total",
  "active",
  "newCustomer",
  "average",
  "totalWatermark",
  "activeWatermark",
] as const;

export const artSources = [
  ...shared.map((name) => [name, "original-v011-v012"] as const),
  ...customer.map((name) => [name, "original-v013-v014"] as const),
];

export type CustomerArtwork = Readonly<
  Record<(typeof artSources)[number][0], string>
>;
