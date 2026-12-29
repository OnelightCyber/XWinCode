import { srcSet, type Shot } from "@/lib/shots";
import styles from "./guide.module.css";

export function GuideFigure({ shot, alt, caption }: { shot: Shot; alt: string; caption: string }) {
  return (
    <figure className={styles.figure}>
      <picture>
        <source type="image/avif" srcSet={srcSet(shot)} sizes="(min-width: 1100px) 1040px, 94vw" />
        <img src={shot.fallback.src} alt={alt} width={1440} height={843} decoding="async" />
      </picture>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
