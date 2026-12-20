import { protectedPreviewConfig, startPreview } from "./render-preview.mjs";

export function hostingerPreviewConfig(env) {
  const origin = env.SOUQAK_PREVIEW_ORIGIN;
  const host = origin?.slice("https://".length);
  const labels = host?.split(".") ?? [];
  if (env.SOUQAK_PREVIEW_MODE !== "hostinger" ||
      Object.keys(env).some(name => name === "RENDER" || name.startsWith("RENDER_")) ||
      !origin?.startsWith("https://") || host.length > 253 || /[^a-z0-9.-]/.test(host) ||
      labels.length < 2 ||
      !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      !/^[a-z][a-z0-9-]*[a-z0-9]$/.test(labels.at(-1)) ||
      host.endsWith(".onrender.com")) {
    throw new Error("Invalid preview configuration");
  }
  return protectedPreviewConfig(env, host, origin, 3180);
}

if (import.meta.main) {
  // Docker publishes this container listener on the host loopback only.
  await startPreview(hostingerPreviewConfig, "0.0.0.0");
}
