import { gitHead } from "./git";
import { api } from "./ipc";
import { getDoc } from "./models";
import { useStore } from "./store";
import type { GitBlame } from "./types";

interface Entry {
  version: number;
  head: string;
  result: Promise<GitBlame | null>;
}

const cache = new Map<string, Entry>();

export const isUncommitted = (hash: string) => /^0+$/.test(hash);

export function blameFor(path: string): Promise<GitBlame | null> {
  const root = useStore.getState().project?.root;
  const doc = getDoc(path);
  const head = gitHead();
  if (!root || !doc || !head || doc.model.isDisposed()) return Promise.resolve(null);
  const version = doc.model.getAlternativeVersionId();
  const key = path.toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.version === version && hit.head === head) return hit.result;
  const result = api.gitBlame(root, path, doc.model.getValue()).catch(() => null);
  cache.set(key, { version, head, result });
  return result;
}
