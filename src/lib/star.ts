import { create } from "zustand";
import { openExternal, REPO } from "./links";
import { useStore } from "./store";

const KEY = "xwc.star";
const FIRST = 3;
const AGAIN = 20;
const MAX_ASKS = 2;
const DELAY = 45_000;
const RETRY = 20_000;

interface Memory {
  opens: number;
  next: number;
  asks: number;
}

interface StarState {
  asking: boolean;
  ask(): void;
  accept(): Promise<void>;
  postpone(): void;
  refuse(): void;
}

const fresh: Memory = { opens: 0, next: FIRST, asks: 0 };

function read(): Memory {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved && typeof saved === "object" ? { ...fresh, ...saved } : fresh;
  } catch {
    return fresh;
  }
}

function write(memory: Memory) {
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    return;
  }
}

const never = () => write({ ...read(), asks: MAX_ASKS });

export const useStar = create<StarState>((set) => ({
  asking: false,

  ask() {
    const memory = read();
    write({ ...memory, asks: memory.asks + 1, next: memory.opens + AGAIN });
    set({ asking: true });
  },

  async accept() {
    never();
    set({ asking: false });
    await openExternal(REPO);
  },

  postpone() {
    set({ asking: false });
  },

  refuse() {
    never();
    set({ asking: false });
  },
}));

export function watchForStar(): () => void {
  const memory = read();
  const opens = memory.opens + 1;
  write({ ...memory, opens });
  if (memory.asks >= MAX_ASKS || opens < memory.next) return () => undefined;
  let timer = 0;
  const attempt = () => {
    const { sheet, task } = useStore.getState();
    if (sheet || task?.status === "running" || !document.hasFocus()) timer = window.setTimeout(attempt, RETRY);
    else useStar.getState().ask();
  };
  timer = window.setTimeout(attempt, DELAY);
  return () => window.clearTimeout(timer);
}
