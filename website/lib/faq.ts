import { site } from "@/lib/site";

export type Question = { q: string; a: string; more?: { href: string; label: string } };

export const QUESTIONS: Question[] = [
  {
    q: "Is this Xcode?",
    a: "No. Xcode is made by Apple and only runs on macOS. XWinCode is an independent, open-source IDE for Windows with a layout you will recognize. It is not affiliated with Apple.",
    more: { href: "/xcode-for-windows", label: "See what works and what does not" },
  },
  {
    q: "Can I really build iPhone apps without a Mac?",
    a: "Yes. XWinCode compiles your Swift code on your PC, signs it with your Apple ID and installs it on your iPhone over USB or Wi-Fi. The live preview works before you plug anything in.",
  },
  {
    q: "What do I need to start?",
    a: "A PC with Windows 10 or 11 (x64). For iPhone apps you also need a free Apple ID, an iPhone, and the Xcode file from Apple's developer site, which the iOS SDK is taken from. The setup installs the rest.",
    more: { href: "/setup", label: "Follow the setup guide" },
  },
  {
    q: "Do I need a paid Apple Developer account?",
    a: "No. A free Apple ID is enough to run apps on your own iPhone. Apple stops those apps after seven days, so XWinCode reminds you and reinstalls them in one click.",
  },
  {
    q: "Can I publish to the App Store?",
    a: "Not from XWinCode today. It can export an .ipa file, but App Store uploads need a paid Apple Developer account and are not supported yet.",
  },
  {
    q: "Is the preview Apple's Simulator?",
    a: "No, the Simulator only runs on macOS. XWinCode runs your SwiftUI code in its own interpreter and draws a close approximation of iOS. When you want the real thing, Live on iPhone shows the same preview on your phone with Apple's SwiftUI.",
  },
  {
    q: "What about Apple's license?",
    a: "XWinCode contains no Apple software. The iOS SDK comes from the Xcode file you download yourself with your own Apple ID. Apple's license only allows its use on Apple computers, so that decision is yours.",
  },
  {
    q: "Is it free?",
    a: "Yes. XWinCode is free and open source under the GPL-3.0, with no account and no telemetry. If you use the AI assistant with your own key, you pay only your provider.",
    more: { href: site.license, label: "Read the license" },
  },
];
