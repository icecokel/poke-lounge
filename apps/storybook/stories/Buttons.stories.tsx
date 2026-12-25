import type { Meta, StoryObj } from "@storybook/react-vite";
import { Plus, Settings, ChevronRight } from "lucide-react";
import { Button, IconButton, ButtonLink, Stack, Inline, Panel, Text } from "@ui-kit";

export default {
  title: "Actions/Button",
  component: Button,
  args: {
    children: "방 만들기",
    variant: "primary",
    size: "regular",
    full: false,
    busy: false,
    disabled: false,
  },
  argTypes: {
    variant: {
      control: "inline-radio",
      options: ["primary", "secondary", "ready", "danger", "ghost", "link"],
    },
    size: { control: "radio", options: ["small", "regular", "large", "touch"] },
    children: { control: "text" },
  },
} satisfies Meta<typeof Button>;
export const Playground: StoryObj<typeof Button> = { name: "버튼 조정" };
function ButtonSet() {
  return (
    <Stack gap={4}>
      <Inline gap={3}>
        <Button variant="primary">
          <Plus />방 만들기
        </Button>
        <Button variant="ready">준비</Button>
        <Button variant="danger">나가기</Button>
      </Inline>
      <Inline gap={3}>
        <Button variant="ghost">취소</Button>
        <Button disabled>준비 중</Button>
        <Button busy>저장 중</Button>
        <IconButton bar icon={<Settings />} label="상단 설정" />
      </Inline>
    </Stack>
  );
}
export const Variants = {
  name: "역할과 상태",
  render: () => (
    <Panel>
      <ButtonSet />
    </Panel>
  ),
};
export const Sizes = {
  name: "크기와 링크",
  render: () => (
    <Panel>
      <Stack>
        <Inline gap={3}>
          <Button size="small">작게</Button>
          <Button>기본</Button>
          <Button size="large">크게</Button>
          <Button size="touch">터치</Button>
        </Inline>
        <Button variant="primary" full>
          다음 단계
          <ChevronRight />
        </Button>
        <ButtonLink asChild>
          <a href="#guide">가이드로 이동</a>
        </ButtonLink>
        <div id="guide">
          <Text>텍스트와 아이콘을 함께 쓰는 링크입니다.</Text>
        </div>
      </Stack>
    </Panel>
  ),
};
