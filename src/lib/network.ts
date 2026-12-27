import { create } from "zustand";
import type { LoadReply, LoadRequest } from "./preview/tasks";

export type NetworkMode = "normal" | "slow" | "offline" | "timeout" | "error";

export interface NetworkCall {
  id: number;
  method: string;
  url: string;
  sent: Record<string, string>;
  payload: string | null;
  start: number;
  ms: number | null;
  status: number | null;
  error: string | null;
  headers: Record<string, string>;
  body: string;
  size: number;
  simulated: boolean;
}

const MAX_CALLS = 200;
const KEEP_BODY = 400_000;
const SLOW_LATENCY = 2000;
const SLOW_BYTES = 50_000;
const SLOW_LIMIT = 15_000;

interface NetworkState {
  mode: NetworkMode;
  calls: NetworkCall[];
  setMode: (mode: NetworkMode) => void;
  clear: () => void;
}

export const useNetwork = create<NetworkState>((set) => ({
  mode: "normal",
  calls: [],
  setMode: (mode) => set({ mode }),
  clear: () => set({ calls: [] }),
}));

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export const bytesIn = (base64: string) => Math.max(0, Math.floor((base64.length * 3) / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0));

let next = 0;

export async function throughNetwork(request: LoadRequest, load: (request: LoadRequest) => Promise<LoadReply | { error: string }>): Promise<LoadReply | { error: string }> {
  const { mode } = useNetwork.getState();
  const id = ++next;
  const start = Date.now();
  const call: NetworkCall = { id, method: request.method.toUpperCase(), url: request.url, sent: request.headers, payload: request.body, start, ms: null, status: null, error: null, headers: {}, body: "", size: 0, simulated: mode !== "normal" };
  useNetwork.setState((s) => ({ calls: [...s.calls, call].slice(-MAX_CALLS) }));
  const finish = (patch: Partial<NetworkCall>) => useNetwork.setState((s) => ({ calls: s.calls.map((c) => (c.id === id ? { ...c, ms: Date.now() - start, ...patch } : c)) }));

  if (mode === "offline") {
    await pause(60);
    finish({ error: "notConnectedToInternet" });
    return { error: "notConnectedToInternet" };
  }
  if (mode === "timeout") {
    await pause(Math.min(Math.max(request.timeout, 1), 5) * 1000);
    finish({ error: "timedOut" });
    return { error: "timedOut" };
  }
  if (mode === "error") {
    await pause(200);
    const body = btoa('{"error":"Internal Server Error"}');
    const headers = { "content-type": "application/json" };
    finish({ status: 500, headers, body, size: bytesIn(body) });
    return { status: 500, url: request.url, headers, body };
  }
  if (mode === "slow") await pause(SLOW_LATENCY);
  const reply = await load(request);
  if ("error" in reply) {
    finish({ error: reply.error });
    return reply;
  }
  const size = bytesIn(reply.body);
  if (mode === "slow") await pause(Math.min((size / SLOW_BYTES) * 1000, SLOW_LIMIT));
  finish({ status: reply.status, headers: reply.headers, body: reply.body.length > KEEP_BODY ? "" : reply.body, size });
  return reply;
}
