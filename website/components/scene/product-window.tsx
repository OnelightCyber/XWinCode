import { shots, srcSet, type Shot } from "@/lib/shots";
import styles from "./product-window.module.css";

const LAYERS: { shot: Shot; alt: string }[] = [
  { shot: shots.editor, alt: "XWinCode with a SwiftUI weather app: the project on the left, the code in the middle and a live iPhone preview on the right." },
  { shot: shots.night, alt: "The same app after a tap on its button: the preview now shows the night." },
  { shot: shots.watch, alt: "The weather app previewed on an Apple Watch Ultra 3." },
  { shot: shots.ai, alt: "The AI assistant proposing a new button, shown as a change to review with Apply and Reject." },
  { shot: shots.run, alt: "The console while the app is compiled, signed and installed on an iPhone." },
  { shot: shots.debug, alt: "The debugger paused on a line, with variables, a watched value and the call stack." },
];

export function ProductWindow({ layer }: { layer: number }) {
  return (
    <div className={styles.window}>
      <div className={styles.world} data-camera>
        {LAYERS.map(({ shot, alt }, index) => (
          <picture key={alt} className={styles.layer} data-on={index <= layer || undefined}>
            <source
              type="image/avif"
              srcSet={srcSet(shot)}
              sizes="(max-width: 720px) 320vw, 150vw"
            />
            <img src={shot.fallback.src} alt={index === layer ? alt : ""} width={1440} height={843} decoding="async" fetchPriority={index === 0 ? "high" : "low"} />
          </picture>
        ))}
        <span className={styles.pointer} data-pointer aria-hidden="true">
          <i />
          <svg viewBox="0 0 28 28">
            <path d="M6 3.5 22.5 14l-7.4 1.6-4 6.6z" />
          </svg>
        </span>
      </div>
    </div>
  );
}
