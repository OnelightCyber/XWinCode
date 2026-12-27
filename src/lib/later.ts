import { useEffect, useState, type ComponentType } from "react";

export function later<P>(load: () => Promise<ComponentType<P>>) {
  let ready: ComponentType<P> | null = null;
  let loading: Promise<ComponentType<P>> | null = null;
  const fetch = () => {
    loading ??= load().then(
      (part) => (ready = part),
      (e) => {
        loading = null;
        throw e;
      },
    );
    return loading;
  };
  const usePart = () => {
    const [part, setPart] = useState<ComponentType<P> | null>(() => ready);
    useEffect(() => {
      if (part) return;
      let live = true;
      void fetch().then((p) => live && setPart(() => p), (e) => live && setPart(() => () => { throw e; }));
      return () => {
        live = false;
      };
    }, [part]);
    return part;
  };
  return { fetch, usePart };
}
