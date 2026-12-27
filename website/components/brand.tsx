import { base } from "@/lib/site";

export function Logo({ size = 28 }: { size?: number }) {
  return <img src={`${base}/logo.svg`} alt="" width={size} height={size} style={{ width: size, height: size }} decoding="async" />;
}

export function Lockup() {
  return (
    <span className="flex items-center gap-2.5">
      <Logo size={30} />
      <span className="text-[17px] font-semibold tracking-[-0.02em]">XWinCode</span>
    </span>
  );
}
