import { cn } from "@/lib/utils";

export function PartyBallIcon({ status }: { status: "ready" | "empty" | "fainted" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative block size-full rounded-full border-[length:calc(2em/19)] border-[#394139] bg-[linear-gradient(#e7514d_0_42%,#394139_42%_59%,#fffbea_59%)] shadow-[0_1px_0_#fffbea] before:absolute before:inset-0 before:m-auto before:size-[calc(7em/19)] before:rounded-full before:border-[length:calc(2em/19)] before:border-[#394139] before:bg-[#fffbea] before:content-['']",
        status !== "ready" && "grayscale",
        status === "empty" && "opacity-70",
      )}
    >
      {status === "fainted" && (
        <span className="absolute inset-0 flex items-center justify-center text-[1.1em] leading-none font-black text-[#222] [text-shadow:0_0_2px_white]">
          ×
        </span>
      )}
    </span>
  );
}
