import {
  AiMagicIcon,
  AiSparklesIcon,
  Bug01Icon,
  CableIcon,
  ChartColumnIcon,
  Clock01Icon,
  CodeFolderIcon,
  CommandLineIcon,
  Cursor01Icon,
  DashboardSquare01Icon,
  GitBranchIcon,
  LanguageCircleIcon,
  Layers01Icon,
  LayoutTwoColumnIcon,
  PlayIcon,
  SmartPhone01Icon,
  SmartWatch01Icon,
  SourceCodeIcon,
  TestTube01Icon,
  Wifi01Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { shots, type Shot } from "@/lib/shots";

export type Story = {
  title: string;
  summary: string;
  cover: { shot: Shot; alt: string; zoom: number; x: number; y: number; night?: boolean };
  highlights: { icon: IconSvgElement; title: string; body: string }[];
};

export const STORIES: Record<string, Story> = {
  "2.3.0": {
    title: "Your Xcode projects, on your PC.",
    summary: "Open a project you already have, add a widget to it, and see both in a preview that looks much closer to iOS.",
    cover: { shot: shots.widget, alt: "A weather widget in two sizes on the Home Screen of the preview, beside its Swift code.", zoom: 1.25, x: 100, y: 60 },
    highlights: [
      { icon: CodeFolderIcon, title: "Xcode projects", body: "Open an .xcodeproj, or clone one from its GitHub link." },
      { icon: DashboardSquare01Icon, title: "Widgets", body: "Add one in a single step and see it on the Home Screen." },
      { icon: AiMagicIcon, title: "Autopilot", body: "The assistant builds, tests and corrects its own work." },
      { icon: Wifi01Icon, title: "Network tab", body: "Read every request, then try it slow or offline." },
    ],
  },
  "2.2.0": {
    title: "An assistant that knows your project.",
    summary: "Ten AI providers to choose from, Apple Watch and iPhone Duo in the preview, and a navigator for your tests.",
    cover: { shot: shots.ai, alt: "The AI assistant proposing a change to a SwiftUI view, with Apply and Reject.", zoom: 1.68, x: 100, y: 16, night: true },
    highlights: [
      { icon: AiSparklesIcon, title: "AI assistant", body: "It reads your code and proposes edits you approve one by one." },
      { icon: SmartWatch01Icon, title: "Apple Watch", body: "Five models, with your watchOS code taken into account." },
      { icon: TestTube01Icon, title: "Tests", body: "Run them all, one suite or a single one, and see why it failed." },
      { icon: Clock01Icon, title: "Local history", body: "Every save is kept, ready to compare and restore." },
    ],
  },
  "2.1.0": {
    title: "Git, charts and a split editor.",
    summary: "Commit without leaving the window, draw Swift Charts in the preview, and work on two files side by side.",
    cover: { shot: shots.git, alt: "The Source Control navigator beside a comparison with the last commit.", zoom: 1.12, x: 0, y: 0 },
    highlights: [
      { icon: GitBranchIcon, title: "Source control", body: "Stage, commit, branch, pull and push." },
      { icon: ChartColumnIcon, title: "Swift Charts", body: "Bars, lines, areas, points and pies, drawn in the preview." },
      { icon: LayoutTwoColumnIcon, title: "Split editor", body: "The same file twice, or two files next to each other." },
      { icon: Layers01Icon, title: "Liquid Glass", body: "Glass effects and buttons, right in the Canvas." },
    ],
  },
  "2.0.0": {
    title: "A live preview for SwiftUI.",
    summary: "The Canvas arrives: your views run beside the code and react to every click. So does a debugger.",
    cover: { shot: shots.variants, alt: "The same SwiftUI view on three iPhone sizes, beside its code.", zoom: 1.5, x: 100, y: 26, night: true },
    highlights: [
      { icon: SmartPhone01Icon, title: "Canvas", body: "A preview that redraws as you type, on 29 iPhone models." },
      { icon: CableIcon, title: "Live on iPhone", body: "The same preview on your phone, with Apple's own SwiftUI." },
      { icon: Bug01Icon, title: "Debugger", body: "Breakpoints, variables and stepping for Windows programs." },
      { icon: Cursor01Icon, title: "Click to edit", body: "Click a view to find its code, then change it from the Inspector." },
    ],
  },
  "0.1.0": {
    title: "The first public release.",
    summary: "A Swift editor, a build system and an iPhone installer, together in one Windows app.",
    cover: { shot: shots.run, alt: "The console after an app was built, signed and installed on an iPhone.", zoom: 2.15, x: 38, y: 100 },
    highlights: [
      { icon: SourceCodeIcon, title: "Swift editor", body: "Completion, live errors, rename and go to definition." },
      { icon: PlayIcon, title: "Build and run", body: "Windows programs, and iPhone apps signed with your Apple ID." },
      { icon: CommandLineIcon, title: "Terminal", body: "PowerShell, Command Prompt or WSL, inside the window." },
      { icon: LanguageCircleIcon, title: "Eight languages", body: "The interface follows the language of Windows." },
    ],
  },
};
