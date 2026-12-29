// What runs without asking, and what the user has allowed for good.
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

export const RULES_FILE = join(homedir(), ".coding-agent", "permissions.json");

const SECRET_FILE = /^(\.env.*|.*\.(pem|key)|id_(rsa|ed25519|ecdsa)|\.npmrc|\.netrc|credentials.*)$/i;
const GUARDED_DIRS = new Set([".git", ".ssh", ".aws", ".coding-agent"]);

/** Where a path really leads, following links. null if that cannot be told. */
function realPath(path: string): string | null {
  try {
    return realpathSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null;
    // A link to nowhere exists but cannot be followed: writing to it could land anywhere.
    if (lstatSync(path, { throwIfNoEntry: false })) return null;
    const parent = realPath(dirname(path));
    return parent && join(parent, basename(path));
  }
}

/** Anything this does not recognise needs asking. */
export function needsApproval(name: string, input: unknown, root: string): boolean {
  if (name === "take_note") return false;
  if (name !== "read_file" && name !== "write_file") return true;

  const path = (input as { path?: unknown } | null)?.path;
  if (typeof path !== "string") return true;
  const full = resolve(root, path);
  const real = realPath(full);
  const realRoot = realPath(root);
  if (!real || !realRoot) return true;

  const inside = relative(realRoot, real);
  if (inside === ".." || inside.startsWith(`..${sep}`)) return true;
  if (SECRET_FILE.test(basename(real)) || real.split(sep).some((part) => GUARDED_DIRS.has(part))) return true;

  // Creating is free, replacing is not.
  return name === "write_file" && lstatSync(full, { throwIfNoEntry: false }) !== undefined;
}

/** "Always allow" answers: exact matches only, kept per project outside the project. */
export function savedRules(root: string, file = RULES_FILE) {
  const load = (): Record<string, string[]> => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw new Error(`Cannot read ${file}: ${(error as Error).message}`);
    }
  };

  const key = (name: string, input: unknown): string => {
    const args = (input ?? {}) as { command?: unknown; path?: unknown };
    if (name === "run_command") return JSON.stringify([name, args.command]);
    if (typeof args.path !== "string") return JSON.stringify([name, input]);
    const full = resolve(root, args.path);
    return JSON.stringify([name, realPath(full) ?? full]);
  };

  return {
    has: (name: string, input: unknown) => load()[root]?.includes(key(name, input)) ?? false,
    add(name: string, input: unknown) {
      const all = load();
      all[root] = [...new Set([...(all[root] ?? []), key(name, input)])];
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
    },
  };
}
