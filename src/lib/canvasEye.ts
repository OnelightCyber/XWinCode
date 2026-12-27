export interface LookRequest {
  view?: string;
  dark?: boolean;
  language?: string;
}

export interface LookResult {
  area: DOMRect;
  zoom: number;
  shown: string;
  device: string;
  dark: boolean;
  views: string[];
  languages: string[];
  problems: string[];
  restore: () => void;
}

type Eye = (request: LookRequest) => Promise<LookResult>;

let eye: { path: string; look: Eye } | null = null;

export function openEye(path: string, look: Eye): () => void {
  const mine = { path, look };
  eye = mine;
  return () => {
    if (eye === mine) eye = null;
  };
}

export async function waitForEye(path: string | null, ms = 12000): Promise<Eye | null> {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (eye && (!path || eye.path.toLowerCase() === path.toLowerCase())) return eye.look;
    await new Promise((done) => setTimeout(done, 80));
  }
  return null;
}
