"use client";

import { useEffect, useState } from "react";
import type { Snapshot } from "./markas";

export function useSnapshot(): { data: Snapshot | null; tersambung: boolean } {
  const [data, setData] = useState<Snapshot | null>(null);
  const [tersambung, setTersambung] = useState(false);

  useEffect(() => {
    let mati = false;
    fetch("/api/snapshot")
      .then((r) => (r.ok ? (r.json() as Promise<Snapshot>) : null))
      .then((s) => !mati && s && setData(s))
      .catch(() => {});

    const es = new EventSource("/api/events");
    es.onopen = () => setTersambung(true);
    es.onerror = () => setTersambung(false);
    es.onmessage = (e: MessageEvent<string>) => {
      try {
        setData(JSON.parse(e.data) as Snapshot);
        setTersambung(true);
      } catch {}
    };
    return () => {
      mati = true;
      es.close();
    };
  }, []);

  return { data, tersambung };
}
