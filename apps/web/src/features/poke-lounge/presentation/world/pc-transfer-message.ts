import {
  withConjunctionParticle,
  withObjectParticle,
} from "@poke-lounge/battle/battle-message-text";
import type { PcTransferResult } from "../../application/world/pc-transfer";
export function formatPcTransferResult(result: PcTransferResult): string {
  switch (result.kind) {
    case "deposited":
      return `${withObjectParticle(result.name)} PC 박스에 보관했다.`;
    case "withdrawn":
      return `${withObjectParticle(result.name)} 파티로 데려왔다.`;
    case "swapped":
      return `${withConjunctionParticle(result.name)} 파티 포켓몬을 교체했다.`;
    case "choose-party":
      return `파티가 가득 찼다. ${withConjunctionParticle(result.name)} 바꿀 파티 포켓몬을 골라라.`;
    case "rejected":
      return {
        "last-pokemon": "싸울 포켓몬이 없어집니다!",
        "empty-party": "선택한 파티 슬롯이 비어 있다.",
        "empty-box": "박스가 비어 있다.",
        "invalid-box": "선택한 박스 슬롯이 비어 있다.",
        "select-party": "교체할 파티 포켓몬을 선택해라.",
        "select-deposit": "맡길 포켓몬을 선택해라.",
        "select-box": "데려올 포켓몬을 선택해라.",
        "fainted-active-replacement": "기절한 포켓몬은 선두 슬롯으로 교체할 수 없다.",
      }[result.reason];
  }
}
