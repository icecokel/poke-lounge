import type { PokeLoungeLocale } from "../poke-lounge-copy";

type ConnectionNoticeCopy = {
  deviceOffline: string;
  roomReconnecting: string;
  roomStalled: string;
};

const copy: Record<PokeLoungeLocale, ConnectionNoticeCopy> = {
  "ko-KR": {
    deviceOffline: "인터넷 연결이 끊겼습니다. 연결되면 자동으로 이어집니다.",
    roomReconnecting: "서버와 연결이 끊겼습니다. 자동으로 다시 연결하는 중입니다…",
    roomStalled: "계속 연결되지 않으면 새로고침해 주세요.",
  },
  "en-US": {
    deviceOffline: "You're offline. We'll pick up where you left off once you're back online.",
    roomReconnecting: "Lost connection to the server. Reconnecting automatically…",
    roomStalled: "If it still doesn't connect, please reload the page.",
  },
  "ja-JP": {
    deviceOffline: "インターネット接続が切れました。接続が戻ると自動で再開します。",
    roomReconnecting: "サーバーとの接続が切れました。自動で再接続しています…",
    roomStalled: "つながらない場合は再読み込みしてください。",
  },
};

export function getConnectionNoticeCopy(locale: PokeLoungeLocale): ConnectionNoticeCopy {
  return copy[locale] ?? copy["ko-KR"];
}
