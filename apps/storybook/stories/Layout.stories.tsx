import { LayoutLab, ListExample } from "./LayoutLab";
import type { StoryObj } from "@storybook/react-vite";
import { BookOpen, LayoutGrid } from "lucide-react";
import {
  ActionBar,
  Badge,
  MediaFrame,
  Button,
  Container,
  Frame,
  Grid,
  Heading,
  Inline,
  Inset,
  Panel,
  SectionHeader,
  Split,
  Stack,
  Text,
} from "@ui-kit";
import { DirectoryExample, PartyExamples, RoomOptions } from "./examples";

export default { title: "Layout/Structure", parameters: { width: "wide" } };
export const Widths = {
  name: "Screen · Container",
  render: () => (
    <Stack>
      {(["compact", "regular", "wide"] as const).map((width, i) => (
        <Container width={width} key={width}>
          <Panel>
            <SectionHeader
              icon={<LayoutGrid />}
              title={width}
              action={<Badge>{[456, 720, 1088][i]}px</Badge>}
            />
            <Text tone="muted">{["입장과 설정", "목록과 상세", "여러 패널 조합"][i]}</Text>
          </Panel>
        </Container>
      ))}
    </Stack>
  ),
};
export const Flow: StoryObj<{ gap: 0 | 1 | 2 | 3 | 4 | 5 | 6 }> = {
  name: "Stack · Inline · Inset",
  args: { gap: 4 },
  argTypes: { gap: { control: "radio", options: [0, 1, 2, 3, 4, 5, 6] } },
  render: ({ gap }) => (
    <Frame>
      <Inset padding={gap}>
        <Stack gap={gap}>
          <Heading>세로 배치와 가로 배치</Heading>

          <Inline gap={gap}>
            {["기본", "참여 가능", "모집 중", "대기 중", "마감"].map(item => (
              <Panel key={item} tone="soft" padding={gap}>
                {item}
              </Panel>
            ))}
          </Inline>
          <Text tone="muted">같은 간격 값을 안쪽 여백과 요소 사이에 적용합니다.</Text>
        </Stack>
      </Inset>
    </Frame>
  ),
};
export const Cards: StoryObj<{ min: number }> = {
  name: "Grid · 자동 열 수",
  args: { min: 260 },
  argTypes: { min: { control: { type: "range", min: 160, max: 480, step: 20 } } },
  render: ({ min }) => (
    <Grid min={min}>
      {["방 만들기", "방 참여", "대기실", "첫 파트너", "파티 관리", "리그 기록"].map((title, i) => (
        <Panel key={title}>
          <SectionHeader title={title} action={<Badge>0{i + 1}</Badge>} />
        </Panel>
      ))}
    </Grid>
  ),
};
export const Columns: StoryObj<typeof Split> = {
  name: "Split · 본문과 보조 영역",
  args: { ratio: "2:1", gap: 5 },
  argTypes: {
    ratio: { control: "radio", options: ["1:1", "2:1", "1:2"] },
    gap: { control: "select", options: [0, 1, 2, 3, 4, 5, 6] },
  },
  render: args => (
    <Split
      {...args}
      main={
        <Panel>
          <DirectoryExample />
        </Panel>
      }
      aside={
        <Panel tone="soft">
          <PartyExamples />
        </Panel>
      }
    />
  ),
};
export const Surfaces: StoryObj<typeof Panel> = {
  name: "Panel · 표면과 여백",
  args: { tone: "paper", padding: 5 },
  argTypes: {
    tone: { control: "inline-radio", options: ["paper", "soft", "gold", "plain"] },
    padding: { control: "select", options: [0, 1, 2, 3, 4, 5, 6] },
  },
  render: args => (
    <Panel {...args}>
      <Stack>
        <SectionHeader title="방 설정" action={<Badge>선택</Badge>} />

        <RoomOptions />
      </Stack>
    </Panel>
  ),
};
export const Shell = {
  name: "Frame · SectionHeader · ActionBar",
  render: () => (
    <Container width="compact">
      <Frame>
        <Inset>
          <SectionHeader title="파티 편성" action={<Badge>3 / 6</Badge>} />
        </Inset>
        <Inset>
          <PartyExamples />
        </Inset>
        <ActionBar sticky>
          <Button disabled>선택 완료</Button>
        </ActionBar>
      </Frame>
    </Container>
  ),
};
export const Hero = {
  name: "MediaFrame · 가이드 이미지",
  render: () => (
    <Panel>
      <Stack>
        <SectionHeader level={1} title="리그 모드" icon={<BookOpen />} />
        <MediaFrame>
          <img src="/landscape/autumn-village.webp" alt="단풍이 물든 마을" />
        </MediaFrame>
      </Stack>
    </Panel>
  ),
};
export const Arrange = { name: "레이아웃 조정", render: LayoutLab };
export const List = {
  name: "ScrollArea · ItemList · ListRow",
  parameters: { width: "compact" },
  render: () => <ListExample />,
};
