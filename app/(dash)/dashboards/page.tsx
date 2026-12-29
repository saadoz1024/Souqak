import Workspace from "../../../components/dashboards/workspace";

// Asked at every visit: the setting belongs to the running server, not to the build.
export const dynamic = "force-dynamic";

export default function Home() {
  return <Workspace area="home" stored={Boolean(process.env.SOUQAK_DATABASE_URL)} />;
}
