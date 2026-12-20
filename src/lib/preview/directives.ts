import type { Token } from "./lexer";

export type Platform = "iOS" | "watchOS";

const FRAMEWORKS = new Set([
  "SwiftUI",
  "UIKit",
  "Foundation",
  "Combine",
  "Observation",
  "SwiftData",
  "Charts",
  "MapKit",
  "AVFoundation",
  "AVKit",
  "CoreData",
  "CoreLocation",
  "CoreMotion",
  "CoreHaptics",
  "HealthKit",
  "PhotosUI",
  "StoreKit",
  "WidgetKit",
  "ActivityKit",
  "AppIntents",
  "UserNotifications",
  "WatchConnectivity",
  "WatchKit",
  "CloudKit",
  "GameKit",
  "SpriteKit",
  "SceneKit",
  "RealityKit",
  "ARKit",
  "Vision",
  "VisionKit",
  "CoreML",
  "NaturalLanguage",
  "Speech",
  "LocalAuthentication",
  "AuthenticationServices",
  "TipKit",
  "FoundationModels",
  "CryptoKit",
  "OSLog",
  "os",
  "Darwin",
]);

const WATCH_MISSING = new Set(["UIKit", "ARKit", "RealityKit", "VisionKit", "PhotosUI", "ActivityKit", "AVKit", "WatchConnectivity_iOSOnly"]);
const IOS_MISSING = new Set(["WatchKit"]);

class Condition {
  private i = 0;
  constructor(
    private tokens: Token[],
    private platform: Platform,
  ) {}

  eval(): boolean {
    if (!this.tokens.length) return false;
    const value = this.or();
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private take(value?: string): Token | undefined {
    const tok = this.tokens[this.i];
    if (!tok || (value !== undefined && tok.value !== value)) return undefined;
    this.i++;
    return tok;
  }

  private or(): boolean {
    let value = this.and();
    while (this.peek()?.value === "||") {
      this.i++;
      const right = this.and();
      value = value || right;
    }
    return value;
  }

  private and(): boolean {
    let value = this.unary();
    while (this.peek()?.value === "&&") {
      this.i++;
      const right = this.unary();
      value = value && right;
    }
    return value;
  }

  private unary(): boolean {
    if (this.take("!")) return !this.unary();
    if (this.take("(")) {
      const value = this.or();
      this.take(")");
      return value;
    }
    const tok = this.take();
    if (!tok) return false;
    if (this.peek()?.value === "(") {
      this.i++;
      const args: string[] = [];
      while (this.peek() && this.peek()!.value !== ")") args.push(this.take()!.value);
      this.take(")");
      return this.call(tok.value, args.join(""));
    }
    if (tok.value === "true") return true;
    if (tok.value === "false") return false;
    return tok.value === "DEBUG";
  }

  private call(name: string, arg: string): boolean {
    switch (name) {
      case "os":
        return arg === this.platform;
      case "canImport": {
        const module = arg.split(".")[0];
        if (this.platform === "watchOS" && WATCH_MISSING.has(module)) return false;
        if (this.platform === "iOS" && IOS_MISSING.has(module)) return false;
        return FRAMEWORKS.has(module);
      }
      case "targetEnvironment":
        return false;
      case "arch":
        return arg === (this.platform === "watchOS" ? "arm64_32" : "arm64");
      case "swift":
      case "compiler":
        return arg.startsWith(">=");
      case "hasFeature":
      case "hasAttribute":
        return true;
      default:
        return false;
    }
  }
}

export function applyDirectives(tokens: Token[], platform: Platform): Token[] {
  if (!tokens.some((t) => t.kind === "pound" && t.value === "if")) return tokens;
  const out: Token[] = [];
  const stack: { active: boolean; taken: boolean; parent: boolean }[] = [];
  const live = () => (stack.length ? stack[stack.length - 1].active : true);
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    const directive = tok.kind === "pound" && ["if", "elseif", "else", "endif"].includes(tok.value) ? tok.value : null;
    if (!directive) {
      if (live()) out.push(tok);
      i++;
      continue;
    }
    i++;
    const cond: Token[] = [];
    if (directive === "if" || directive === "elseif") {
      while (i < tokens.length && !tokens[i].nl) cond.push(tokens[i++]);
    }
    if (directive === "if") {
      const parent = live();
      const value = parent && new Condition(cond, platform).eval();
      stack.push({ active: value, taken: value, parent });
    } else if (directive === "elseif") {
      const frame = stack[stack.length - 1];
      if (!frame) continue;
      const value = frame.parent && !frame.taken && new Condition(cond, platform).eval();
      frame.active = value;
      frame.taken = frame.taken || value;
    } else if (directive === "else") {
      const frame = stack[stack.length - 1];
      if (!frame) continue;
      frame.active = frame.parent && !frame.taken;
      frame.taken = true;
    } else {
      stack.pop();
    }
    if (i < tokens.length && live() && out.length) tokens[i] = { ...tokens[i], nl: true };
  }
  return out;
}
