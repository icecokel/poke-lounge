export const POKE_LOUNGE_NOTICE_EVENT = "poke-lounge:notice";
export const POKE_LOUNGE_ACCESSIBLE_STATUS_EVENT = "poke-lounge:accessible-status";

export interface PokeLoungeRoomLeaveRequestDetail {
  /** False keeps the dialog open. */
  confirm(): boolean;
  description: string;
  title: string;
}

export interface PokeLoungeNoticeDetail {
  message: string;
  tone: "info" | "warning" | "error";
}

export interface PokeLoungeAccessibleStatusDetail {
  message: string;
}

/** Null removes the notice on screen. */
export function dispatchPokeLoungeNotice(
  documentRef: Document,
  detail: PokeLoungeNoticeDetail | null,
): void {
  documentRef.dispatchEvent(
    new CustomEvent<PokeLoungeNoticeDetail | null>(POKE_LOUNGE_NOTICE_EVENT, { detail }),
  );
}

export function dispatchPokeLoungeAccessibleStatus(documentRef: Document, message: string): void {
  documentRef.dispatchEvent(
    new CustomEvent<PokeLoungeAccessibleStatusDetail>(POKE_LOUNGE_ACCESSIBLE_STATUS_EVENT, {
      detail: { message },
    }),
  );
}
