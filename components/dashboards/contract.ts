export type Command = { action: string; id?: string; parentId?: string };
export type Result = {
  id?: string;
  slug?: string;
  status?: string;
  published?: boolean;
  orderCount?: number;
};
export type DashboardProps = {
  lang: "ar" | "en";
  run: (command: Command) => Promise<Result | null>;
};
