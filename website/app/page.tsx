import { Scene } from "@/components/scene/scene";
import { Ai } from "@/components/sections/ai";
import { Canvas } from "@/components/sections/canvas";
import { Community } from "@/components/sections/community";
import { Engine } from "@/components/sections/engine";
import { Faq } from "@/components/sections/faq";
import { Everyday, Features } from "@/components/sections/features";
import { AppData, FaqData } from "@/components/structured-data";
import { QUESTIONS } from "@/lib/faq";
import { getRelease } from "@/lib/github";
import { pageMetadata } from "@/lib/metadata";
import { site } from "@/lib/site";

export const metadata = pageMetadata({ title: site.title, description: site.description, path: "/" });

export default async function Home() {
  const release = await getRelease();
  return (
    <>
      <AppData release={release} />
      <FaqData items={QUESTIONS} />
      <Scene release={release} />
      <Features />
      <Ai />
      <Canvas release={release} />
      <Everyday />
      <Engine release={release} />
      <Faq />
      <Community />
    </>
  );
}
