import type { StoryObj } from "@storybook/react-vite";
import { Checkbox, ChoiceGroup, Panel, Stack, Switch, TextField } from "../ui";
import { FieldExamples, RoomOptions, modes } from "./examples";
export default { title: "Forms/Fields", parameters: { width: "compact" } };
export const Input: StoryObj<typeof TextField> = {
  name: "TextField · 입력 상태",
  render: args => <TextField {...args} />,
  args: {
    label: "트레이너 이름",
    placeholder: "이름을 입력하세요",
    hint: "최대 12자",
    maxLength: 12,
    error: "",
    disabled: false,
  },
};
export const Fields = {
  name: "TextField · SelectField",
  render: () => (
    <Panel>
      <FieldExamples />
    </Panel>
  ),
};
export const Choices = {
  name: "ChoiceGroup · 단일 선택",
  render: () => (
    <Panel>
      <Stack>
        <RoomOptions />
        <ChoiceGroup disabled label="변경 불가" options={modes} defaultValue="random" />
      </Stack>
    </Panel>
  ),
};
export const Toggles = {
  name: "Switch · Checkbox",
  render: () => (
    <Panel>
      <Stack>
        <Switch label="배경 음악" defaultChecked />
        <Switch label="화면 효과" />
        <Switch label="기본 설정 사용" disabled defaultChecked />
        <Checkbox label="자동 선택" />
        <Checkbox label="준비 완료" defaultChecked />
        <Checkbox label="잠김" disabled />
      </Stack>
    </Panel>
  ),
};
