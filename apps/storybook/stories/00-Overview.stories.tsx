import { LayoutLab } from "./LayoutLab";
import type { Meta } from "@storybook/react-vite";
import {
  BookOpen,
  Box,
  CircleCheck,
  Columns2,
  Gamepad2,
  LayoutGrid,
  MousePointer2,
  Palette,
  SlidersHorizontal,
  TextCursorInput,
  Users,
} from "lucide-react";
import { Banner, Stack, Grid, Tabs, Container } from "../ui";
import {
  ActionExamples,
  DirectoryExample,
  FieldExamples,
  PartyExample,
  PartyExamples,
  RoomExample,
  Sample,
  SelectionExamples,
  StatusExamples,
} from "./examples";
import { Foundations } from "./Foundations";

export default { title: "Overview", parameters: { width: "wide" } } satisfies Meta;

function Gallery() {
  return (
    <Grid min={410} gap={5}>
      <Sample icon={<MousePointer2 />} title="버튼" tag="Button">
        <ActionExamples />
      </Sample>
      <Sample icon={<SlidersHorizontal />} title="선택과 전환" tag="ChoiceGroup · Switch">
        <SelectionExamples />
      </Sample>
      <Sample icon={<Gamepad2 />} title="파티" tag="PartySlot · HealthBar">
        <PartyExamples />
      </Sample>
      <Sample icon={<CircleCheck />} title="상태와 알림" tag="Badge · Notice">
        <StatusExamples />
      </Sample>
      <Sample icon={<TextCursorInput />} title="입력" tag="TextField · SelectField">
        <FieldExamples />
      </Sample>
      <Sample icon={<Users />} title="방 목록" tag="RoomRow">
        <DirectoryExample />
      </Sample>
    </Grid>
  );
}
export const Catalog = {
  name: "컴포넌트 도감",
  render: () => (
    <Stack gap={5}>
      <Banner
        image="/landscape/autumn-village.webp"
        eyebrow={
          <>
            <BookOpen />
            POKE LOUNGE
          </>
        }
        title="컴포넌트 도감"
      />
      <Tabs
        label="도감 분류"
        defaultValue="kit"
        items={[
          { value: "kit", label: "컴포넌트", icon: <Box />, content: <Gallery /> },
          { value: "layout", label: "레이아웃", icon: <Columns2 />, content: <LayoutLab /> },
          {
            value: "patterns",
            label: "화면 조합",
            icon: <LayoutGrid />,
            content: (
              <Grid gap={5} min={360}>
                <Container width="compact">
                  <RoomExample />
                </Container>
                <Container width="compact">
                  <PartyExample />
                </Container>
              </Grid>
            ),
          },
          { value: "tokens", label: "디자인 토큰", icon: <Palette />, content: <Foundations /> },
        ]}
      />
    </Stack>
  ),
};
