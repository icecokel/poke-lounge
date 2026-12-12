import { Grid } from "../ui";
import { PartyExample, RoomExample } from "./examples";
export default { title: "Patterns/PageLayout", parameters: { width: "compact" } };
export const Room = { name: "방 만들기", render: RoomExample };
export const Team = { name: "파티와 배지", render: PartyExample };
export const Compare = {
  name: "두 화면 비교",
  parameters: { width: "wide" },
  render: () => (
    <Grid min={360} gap={5}>
      <RoomExample />
      <PartyExample />
    </Grid>
  ),
};
