import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const composeFile = fileURLToPath(new URL("../compose.merchant-pilot.yaml", import.meta.url));
const projectLabel = "com.docker.compose.project";
const volumeLabel = "com.docker.compose.volume";
const docker = (args, options) => execFileSync("docker", args, options);

export function startPilot(args, runDocker = docker) {
  if (args.length && (args.length !== 2 || args[0] !== "-p" || !/^[a-z0-9][a-z0-9_-]*$/.test(args[1]))) {
    throw new Error("Usage: node tools/merchant-pilot-start.mjs [-p PROJECT]");
  }
  const compose = ["compose", "-f", composeFile, ...args];
  const capture = { encoding: "utf8" };
  const config = JSON.parse(runDocker([...compose, "config", "--format", "json"], capture));
  const project = config.name;
  const volumeKey = "pilot_data";
  const volume = config.volumes[volumeKey].name;

  // Docker leaves an existing volume and its labels intact when create repeats a name.
  runDocker(["volume", "create", "--label", `${projectLabel}=${project}`,
    "--label", `${volumeLabel}=${volumeKey}`, volume], capture);
  const [existing] = JSON.parse(runDocker(["volume", "inspect", volume], capture));
  if (existing?.Labels?.[projectLabel] !== project || existing.Labels[volumeLabel] !== volumeKey) {
    throw new Error(`Pilot volume ${volume} does not belong to Compose project ${project} as ${volumeKey}. ` +
      "Use the original project and volume together, or choose a new project and an unused loopback port.");
  }
  runDocker([...compose, "up", "-d", "--wait", "database"], { stdio: "inherit" });
}

if (import.meta.main) startPilot(process.argv.slice(2));
