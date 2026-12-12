import type { StoryObj } from "@storybook/react-vite";
import { BadgeCase, DialogueBox, HealthBar, Panel, PartySlot, Stack } from "../ui";
import { DirectoryExample, PartyExamples, medals } from "./examples";
export default { title: "Game/Display", parameters: { width: "compact" } };
export const Party = {
  name: "PartySlot · 파티 목록",
  render: () => (
    <Panel>
      <PartyExamples />
    </Panel>
  ),
};
export const Member: StoryObj<typeof PartySlot> = {
  name: "Sprite · PartySlot",
  render: args => <PartySlot {...args} />,
  args: { name: "리아코", level: 15, hp: 31, maxHp: 45, sprite: "/sprites/158.png" },
  argTypes: {
    hp: { control: { type: "range", min: 0, max: 45 } },
    sprite: {
      options: ["/sprites/152.png", "/sprites/155.png", "/sprites/158.png"],
      control: "select",
    },
  },
};
export const Hp = {
  name: "HealthBar · 남은 체력",
  render: () => (
    <Panel>
      <Stack>
        {[100, 50, 49, 25, 24, 0].map(value => (
          <HealthBar key={value} current={value} max={100} />
        ))}
      </Stack>
    </Panel>
  ),
};
export const Medals: StoryObj<{ earned: number }> = {
  name: "BadgeCase · 배지 수집",
  args: { earned: 5 },
  argTypes: { earned: { control: { type: "range", min: 0, max: 8 } } },
  render: ({ earned }) => (
    <BadgeCase badges={medals.map((medal, i) => ({ ...medal, earned: i < earned }))} />
  ),
};
export const Speech = {
  name: "DialogueBox · 안내 대화",
  render: () => (
    <DialogueBox speaker="라운지 안내원">
      포케 라운지에 온 걸 환영해! 첫 파트너를 골라 봐.
    </DialogueBox>
  ),
};
export const Rooms = {
  name: "RoomRow · 방 목록",
  render: () => (
    <Panel>
      <DirectoryExample />
    </Panel>
  ),
};
