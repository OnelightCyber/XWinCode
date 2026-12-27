import { Fragment } from "react";

const TOKENS = /(`[^`]+`|\[[^\]]+\]\(https?:[^)]+\))/g;
const KEYS = /^(?:(?:Ctrl|Shift|Alt)\+.+|F\d{1,2})$/;

export function Inline({ text }: { text: string }) {
  return text.split(TOKENS).map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      const code = part.slice(1, -1);
      return KEYS.test(code) ? <kbd key={index}>{code}</kbd> : <code key={index}>{code}</code>;
    }
    const link = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
    if (link) {
      return (
        <a key={index} href={link[2]}>
          {link[1]}
        </a>
      );
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}
