import { posix, win32 } from "node:path";
import { homeDirectory } from "../home-directory.js";

export function profilePath({ userDataDir, env = process.env, platform = process.platform, home = homeDirectory() } = {}) {
  const path = platform === "win32" ? win32 : posix;
  const absolute = value => value && path.isAbsolute(value);
  let base;
  if (userDataDir !== undefined) {
    if (!userDataDir) throw Error("Empty --user-data-dir");
    base = path.resolve(userDataDir);
  } else if (platform === "win32") {
    base = [env.LOCALAPPDATA, env.APPDATA].find(absolute);
    if (!base && absolute(home)) base = path.join(home, "AppData", "Local");
  } else if (platform === "darwin") {
    if (absolute(home)) base = path.join(home, "Library", "Application Support");
  } else if (absolute(env.XDG_CONFIG_HOME)) base = env.XDG_CONFIG_HOME;
  else if (absolute(home)) base = path.join(home, ".config");
  return base ? path.join(base, "buninu-browser") : null;
}
