"use client";

import dynamic from "next/dynamic";

const Markas = dynamic(() => import("@/components/markas").then((m) => m.Markas), { ssr: false });

export default function Halaman() {
  return <Markas />;
}
