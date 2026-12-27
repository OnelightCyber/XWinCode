import type { StaticImageData } from "next/image";
import aiSmall from "@/assets/shots/ai-1440.avif";
import aiLarge from "@/assets/shots/ai-2880.avif";
import aiHuge from "@/assets/shots/ai-4320.avif";
import aiJpg from "@/assets/shots/ai-2160.jpg";
import debugSmall from "@/assets/shots/debug-1440.avif";
import debugLarge from "@/assets/shots/debug-2880.avif";
import debugHuge from "@/assets/shots/debug-4320.avif";
import debugJpg from "@/assets/shots/debug-2160.jpg";
import editorSmall from "@/assets/shots/editor-1440.avif";
import editorLarge from "@/assets/shots/editor-2880.avif";
import editorHuge from "@/assets/shots/editor-4320.avif";
import editorJpg from "@/assets/shots/editor-2160.jpg";
import gitSmall from "@/assets/shots/git-1440.avif";
import gitLarge from "@/assets/shots/git-2880.avif";
import gitHuge from "@/assets/shots/git-4320.avif";
import gitJpg from "@/assets/shots/git-2160.jpg";
import nightSmall from "@/assets/shots/night-1440.avif";
import nightLarge from "@/assets/shots/night-2880.avif";
import nightHuge from "@/assets/shots/night-4320.avif";
import nightJpg from "@/assets/shots/night-2160.jpg";
import runSmall from "@/assets/shots/run-1440.avif";
import runLarge from "@/assets/shots/run-2880.avif";
import runHuge from "@/assets/shots/run-4320.avif";
import runJpg from "@/assets/shots/run-2160.jpg";
import variantsSmall from "@/assets/shots/variants-1440.avif";
import variantsLarge from "@/assets/shots/variants-2880.avif";
import variantsHuge from "@/assets/shots/variants-4320.avif";
import variantsJpg from "@/assets/shots/variants-2160.jpg";
import watchSmall from "@/assets/shots/watch-1440.avif";
import watchLarge from "@/assets/shots/watch-2880.avif";
import watchHuge from "@/assets/shots/watch-4320.avif";
import watchJpg from "@/assets/shots/watch-2160.jpg";
import palette from "@/assets/shots/palette.webp";
import widgetSmall from "@/assets/shots/widget-1440.avif";
import widgetLarge from "@/assets/shots/widget-2880.avif";
import widgetHuge from "@/assets/shots/widget-4320.avif";
import widgetJpg from "@/assets/shots/widget-2160.jpg";

export type Shot = { small: StaticImageData; large: StaticImageData; huge: StaticImageData; fallback: StaticImageData };

export const srcSet = (shot: Shot) => `${shot.small.src} 1440w, ${shot.large.src} 2880w, ${shot.huge.src} 4320w`;

export const shots = {
  git: { small: gitSmall, large: gitLarge, huge: gitHuge, fallback: gitJpg },
  widget: { small: widgetSmall, large: widgetLarge, huge: widgetHuge, fallback: widgetJpg },
  ai: { small: aiSmall, large: aiLarge, huge: aiHuge, fallback: aiJpg },
  debug: { small: debugSmall, large: debugLarge, huge: debugHuge, fallback: debugJpg },
  editor: { small: editorSmall, large: editorLarge, huge: editorHuge, fallback: editorJpg },
  night: { small: nightSmall, large: nightLarge, huge: nightHuge, fallback: nightJpg },
  run: { small: runSmall, large: runLarge, huge: runHuge, fallback: runJpg },
  variants: { small: variantsSmall, large: variantsLarge, huge: variantsHuge, fallback: variantsJpg },
  watch: { small: watchSmall, large: watchLarge, huge: watchHuge, fallback: watchJpg },
  palette,
};
