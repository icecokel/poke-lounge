import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { PokeLoungeCopy } from "../poke-lounge-copy";

// 저장 충돌은 보류·로컬·서버를 개별 처리하는 기존 세 갈래 선택창이다.
const dialogClassName =
  "!fixed !top-auto !right-auto !bottom-0 !left-1/2 !z-[1100] !w-[min(100vw,480px)] !max-w-[480px] !max-h-[min(72dvh,560px)] !-translate-x-1/2 !translate-y-0 overflow-auto rounded-t-2xl rounded-b-none border-[3px] border-b-0 border-[#304550] bg-[#fffdf0] px-[max(18px,env(safe-area-inset-right,0px))] pt-5 pb-[max(20px,env(safe-area-inset-bottom,0px))] text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#a8bcb1] [&_button]:rounded [&_button]:border-2 [&_button]:border-[#17231c] [&_button]:font-black [&_button]:shadow-[0_3px_0_#17231c]";

export function HydrationConflictDialog({
  copy,
  hydrationConflictOpen,
  onHydrationOpenChange,
  onDeferHydration,
  onUseLocalHydration,
  onUseServerHydration,
}: {
  copy: PokeLoungeCopy;
  hydrationConflictOpen: boolean;
  onHydrationOpenChange(open: boolean): void;
  onDeferHydration(): void;
  onUseLocalHydration(): void;
  onUseServerHydration(): void;
}) {
  return (
    <AlertDialog open={hydrationConflictOpen} onOpenChange={onHydrationOpenChange}>
      <AlertDialogContent
        className={dialogClassName}
        data-testid="poke-lounge-state-hydration-conflict"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.hydrationConflictTitle}</AlertDialogTitle>
          <AlertDialogDescription>{copy.hydrationConflictDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onDeferHydration}>
            {copy.hydrationDecideLater}
          </AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            onClick={onUseLocalHydration}
            data-testid="poke-lounge-state-hydration-use-local"
          >
            {copy.hydrationUseLocal}
          </Button>
          <Button
            type="button"
            onClick={onUseServerHydration}
            data-testid="poke-lounge-state-hydration-use-server"
          >
            {copy.hydrationUseServer}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
