import type { StoryObj } from "@storybook/react-vite";
import { DialogueBox, Inline, Panel, Sprite, Stack, Button, ActionBar } from "@ui-kit";
import { DirectoryExample, PartyExamples, MedalExample } from "./examples";

export default { title: "Game/Display", parameters: { width: "compact" } };
export const Party = {
  name: "ListRow · 파티 목록",
  render: () => (
    <Panel>
      <PartyExamples />
    </Panel>
  ),
};
export const Member: StoryObj<typeof Sprite> = {
  name: "Sprite · 픽셀 이미지",
  render: args => (
    <Panel>
      <Inline justify="center">
        <Sprite {...args} />
      </Inline>
    </Panel>
  ),
  args: { src: "/sprites/158.png", alt: "리아코", size: 96, frame: 0 },
  argTypes: {
    frame: { options: [0, 1], control: "radio" },
    size: { options: [48, 72, 96, 144], control: "radio" },
  },
};
export const Ready = {
  name: "준비와 게임 시작",
  render: () => (
    <Stack>
      <ActionBar status="모두 준비되면 시작할 수 있어요.">
        <Button variant="ready">준비</Button>
        <Button variant="primary" disabled>
          게임 시작
        </Button>
      </ActionBar>
      <ActionBar status="모두 준비됐어요.">
        <Button selected>준비 취소</Button>
        <Button variant="primary">게임 시작</Button>
      </ActionBar>
    </Stack>
  ),
};
export const Medals: StoryObj<{ earned: number; staggered: boolean }> = {
  name: "BadgeCase · 배지 수집",
  args: { earned: 5, staggered: true },
  argTypes: { earned: { control: { type: "range", min: 0, max: 8 } } },
  render: args => <MedalExample {...args} />,
};
export const Speech = {
  name: "DialogueBox · 안내 대화",
  render: () => (
    <DialogueBox
      lead="라운지 안내원"
      speaker="포케 라운지에 온 걸 환영해! 첫 파트너를 골라 봐."
      level={2}
      indicator="▼"
    />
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
