import type { StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Inline,
  Notice,
  Overlay,
  Panel,
  Progress,
  Stack,
} from "@ui-kit";
import { SettingsSheet, StatusExamples } from "./examples";

export default { title: "Feedback/Status", parameters: { width: "compact" } };
export const Status = {
  name: "Badge · Notice",
  render: () => (
    <Panel>
      <StatusExamples />
    </Panel>
  ),
};
export const Meter: StoryObj<typeof Progress> = {
  name: "Progress · 진행률",
  render: args => <Progress {...args} />,
  args: { value: 5, max: 8, label: "획득한 배지", tone: "success", showValue: true },
  argTypes: {
    value: { control: { type: "range", min: 0, max: 8 } },
    tone: { options: ["success", "warning", "danger", "info"], control: "radio" },
  },
};
export const Empty = {
  name: "EmptyState · 빈 목록",
  render: () => (
    <Panel>
      <EmptyState title="참여 가능한 방이 없습니다" description="잠시 후 다시 확인해 주세요." />
    </Panel>
  ),
};
function DialogExample({
  danger,
  placement,
  confirmDisabled,
  closeOnConfirm,
}: {
  danger: boolean;
  placement: "center" | "bottom";
  confirmDisabled: boolean;
  closeOnConfirm: boolean;
}) {
  const [answer, setAnswer] = useState(false);
  return (
    <Panel>
      <Stack>
        <ConfirmDialog
          cancelLabel="취소"
          title={danger ? "도전을 포기할까요?" : "리그에 입장할까요?"}
          description={
            danger ? "이번 도전 기록이 남지 않습니다." : "입장하면 이번 파티가 확정됩니다."
          }
          placement={placement}
          danger={danger}
          confirmDisabled={confirmDisabled}
          closeOnConfirm={closeOnConfirm}
          confirmAttributes={{ "data-confirm-action": danger ? "forfeit" : "enter" }}
          confirmLabel={danger ? "포기하기" : "입장하기"}
          onConfirm={() => setAnswer(true)}
          trigger={<Button variant={danger ? "danger" : "primary"}>확인창 열기</Button>}
        />
        {answer && (
          <Notice tone="success" dismissLabel="닫기" onDismiss={() => setAnswer(false)}>
            확인을 선택했습니다.
          </Notice>
        )}
      </Stack>
    </Panel>
  );
}
export const Confirm: StoryObj<typeof DialogExample> = {
  name: "ConfirmDialog · 강조와 위치",
  args: { danger: true, placement: "center", confirmDisabled: false, closeOnConfirm: true },
  argTypes: { placement: { options: ["center", "bottom"], control: "radio" } },
  render: args => <DialogExample {...args} />,
};
export const Sheets = {
  name: "Overlay · 중앙과 하단",
  render: () => (
    <Inline gap={3}>
      <Overlay
        closeLabel="닫기"
        title="조작 안내"
        description="방향키로 이동하고 Enter 키로 선택합니다."
        trigger={<Button>안내 열기</Button>}
      />
      <SettingsSheet />
      <Overlay
        placement="fullscreen"
        title="게임 안내"
        closeLabel="닫기"
        trigger={<Button>전체 화면 안내</Button>}
      >
        <Notice
          announce={false}
          action={
            <Button disabled size="small">
              재시도
            </Button>
          }
        >
          연결을 기다리고 있습니다.
        </Notice>
      </Overlay>
    </Inline>
  ),
};
