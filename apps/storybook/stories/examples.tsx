import { useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronRight, Globe, Lock, Plus, Settings, Shield } from "lucide-react";
import {
  ActionBar,
  Badge,
  BadgeCase,
  Button,
  Checkbox,
  ChoiceGroup,
  ConfirmDialog,
  IconButton,
  Inline,
  ItemList,
  Notice,
  Overlay,
  Frame,
  Inset,
  Panel,
  ListRow,
  Sprite,
  RoomRow,
  SectionHeader,
  Stack,
  Switch,
  Text,
  TextField,
} from "@ui-kit";

export const modes = [
  { value: "classic", label: "클래식" },
  { value: "random", label: "랜덤" },
];
export const visibility = [
  { value: "public", label: "공개방", icon: <Globe /> },
  { value: "private", label: "비공개방", icon: <Lock /> },
];
export const durations = [
  { value: "90", label: "90초" },
  { value: "180", label: "3분" },
  { value: "300", label: "5분" },
];
export const medals = [
  ["zephyr", "falkner", "비상", "윙배지"],
  ["hive", "bugsy", "호일", "인섹트배지"],
  ["plain", "whitney", "꼭두", "레귤러배지"],
  ["fog", "morty", "유빈", "팬텀배지"],
  ["storm", "chuck", "사도", "쇼크배지"],
  ["mineral", "jasmine", "규리", "스틸배지"],
  ["glacier", "pryce", "류옹", "아이스배지"],
  ["rising", "clair", "이향", "라이징배지"],
];
export function MedalExample({
  earned = 5,
  staggered = true,
}: {
  earned?: number;
  staggered?: boolean;
}) {
  return (
    <BadgeCase
      staggered={staggered}
      label={`배지 ${earned}/8`}
      badges={medals.map(([key, leader, trainer, name], i) => ({
        name,
        leader: `/faces/${leader}.png`,
        image: `/badges/${key}.png`,
        earned: i < earned,
        label: `${trainer} · ${name} ${i < earned ? "획득" : "미획득"}`,
      }))}
    />
  );
}

export function Sample({
  title,
  tag,
  icon,
  children,
}: {
  title: string;
  tag: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <Panel>
      <Stack gap={4}>
        <SectionHeader
          title={title}
          icon={icon}
          action={
            <Text size="small" tone="muted">
              {tag}
            </Text>
          }
        />

        {children}
      </Stack>
    </Panel>
  );
}
export function SettingsSheet() {
  return (
    <Overlay
      closeAction={<Button full>닫기</Button>}
      bodyClassName="text-left"
      placement="bottom"
      title="게임 설정"
      description="소리와 화면 표시를 조정하세요."
      trigger={<IconButton icon={<Settings />} label="게임 설정" />}
    >
      <Switch defaultChecked label="배경 음악" />
      <Switch defaultChecked label="효과음" />
      <Checkbox label="화면 움직임 줄이기" />
    </Overlay>
  );
}
export function ActionExamples() {
  const [message, setMessage] = useState("");
  return (
    <Stack gap={4}>
      <Inline gap={3}>
        <Button variant="primary" onClick={() => setMessage("참여를 선택했습니다.")}>
          <Plus />
          참여하기
        </Button>
        <Button variant="ready" onClick={() => setMessage("준비를 선택했습니다.")}>
          <Check />
          준비
        </Button>
        <ConfirmDialog
          cancelLabel="취소"
          danger
          title="방을 나갈까요?"
          description="다시 참여하려면 방을 새로 선택해야 합니다."
          confirmLabel="나가기"
          trigger={<Button variant="danger">나가기</Button>}
          onConfirm={() => setMessage("나가기를 선택했습니다.")}
        />
      </Inline>
      <Inline gap={3}>
        <SettingsSheet />
        <Button variant="ghost" onClick={() => setMessage("이전 단계를 선택했습니다.")}>
          <ArrowLeft />
          이전
        </Button>
        <Button disabled>시작 불가</Button>
        <Button busy>저장 중</Button>
      </Inline>
      {message && (
        <Notice tone="success" dismissLabel="닫기" onDismiss={() => setMessage("")}>
          {message}
        </Notice>
      )}
    </Stack>
  );
}
export function SelectionExamples() {
  return (
    <Stack gap={3}>
      <ChoiceGroup label="게임 모드" options={modes} defaultValue="classic" />
      <ChoiceGroup
        label="참가 인원"
        defaultValue={4}
        options={[2, 4, 8].map(value => ({
          value,
          label: `${value}명`,
          inputProps: { "data-capacity": value },
        }))}
      />
      <Inline gap={5}>
        <Switch label="움직임" labelClassName="min-h-11" defaultChecked />
        <Checkbox label="AI 채우기" defaultChecked />
      </Inline>
    </Stack>
  );
}
export function PartyExamples() {
  return (
    <ItemList>
      <ListRow
        leading={<Sprite src="/sprites/152.png" alt="" />}
        title="치코리타"
        description="Lv. 16"
        action={<Badge tone="success">풀</Badge>}
      />
      <ListRow
        leading={<Sprite src="/sprites/155.png" alt="" />}
        title="브케인"
        description="Lv. 14"
        action={<Badge tone="danger">불꽃</Badge>}
      />
      <ListRow
        leading={<Sprite src="/sprites/158.png" alt="" />}
        title="리아코"
        description="Lv. 15"
        action={<Badge tone="info">물</Badge>}
      />
    </ItemList>
  );
}
export function StatusExamples() {
  return (
    <Stack gap={3}>
      <Inline>
        <Badge tone="success">준비 완료</Badge>
        <Badge tone="info">모집 중</Badge>
        <Badge tone="warning">대기 중</Badge>
        <Badge>마감</Badge>
      </Inline>
      <Notice tone="success">파티 구성을 저장했습니다.</Notice>
      <Notice tone="warning">시작하려면 두 명 이상 필요합니다.</Notice>
      <Notice tone="danger">연결이 끊어졌습니다. 다시 시도해 주세요.</Notice>
    </Stack>
  );
}
export function RoomOptions() {
  return (
    <Stack>
      <ChoiceGroup label="게임 모드" options={modes} defaultValue="classic" />
      <ChoiceGroup
        label="참가 인원"
        defaultValue={4}
        options={[2, 4, 8].map(value => ({
          value,
          label: `${value}명`,
          inputProps: { "data-capacity": value },
        }))}
      />
      <ChoiceGroup label="라운드 준비 시간" options={durations} defaultValue="90" />
      <ChoiceGroup label="공개 범위" options={visibility} defaultValue="public" />
      <Checkbox label="빈자리를 AI로 채우기" defaultChecked />
    </Stack>
  );
}

export function RoomExample() {
  const [saved, setSaved] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  return (
    <Frame>
      <Inset>
        <Stack key={resetKey} onChange={() => setSaved(false)}>
          <SectionHeader title="방 만들기" icon={<Plus />} action={<SettingsSheet />} />
          <RoomOptions />
          {saved && <Notice tone="success">설정을 확인했습니다.</Notice>}
        </Stack>
      </Inset>
      <ActionBar>
        <Button
          onClick={() => {
            setResetKey(k => k + 1);
            setSaved(false);
          }}
        >
          초기화
        </Button>
        <ConfirmDialog
          cancelLabel="취소"
          title="이 설정을 사용할까요?"
          description="미리보기에서만 선택을 확인합니다."
          confirmLabel="확인"
          onConfirm={() => setSaved(true)}
          trigger={
            <Button variant="primary">
              설정 확인
              <ChevronRight />
            </Button>
          }
        />
      </ActionBar>
    </Frame>
  );
}

export function PartyExample() {
  return (
    <Panel>
      <Stack>
        <SectionHeader
          icon={<Shield />}
          title="내 파티"
          action={<Badge tone="warning">3 / 6</Badge>}
        />
        <PartyExamples />
        <SectionHeader title="체육관 배지" action={<Text size="small">5 / 8</Text>} />
        <MedalExample />
      </Stack>
    </Panel>
  );
}
export function DirectoryExample() {
  const [selected, setSelected] = useState("");
  return (
    <Stack>
      <ItemList>
        <RoomRow
          title="느긋한 모험"
          status="대기 중"
          mode="클래식"
          duration="3분"
          ai="AI 켜짐"
          humans="사람 2명"
          count={3}
          countLabel="참가 3 / 8"
          joinButtonProps={{ "aria-label": "느긋한 모험 입장", "data-join-room": true }}
          capacity={8}
          joinable
          joinLabel="입장"
          unavailableLabel="입장 불가"
          onJoin={() => setSelected("느긋한 모험")}
        />
        <RoomRow
          title="랜덤 대결"
          status="탐험 중"
          mode="랜덤"
          duration="90초"
          ai="AI 꺼짐"
          humans="사람 4명"
          count={4}
          capacity={8}
          joinable={false}
          joinLabel="입장"
          unavailableLabel="입장 불가"
          onJoin={() => setSelected("랜덤 대결")}
        />
      </ItemList>
      {selected && (
        <Notice tone="success" dismissLabel="닫기" onDismiss={() => setSelected("")}>
          {selected} 선택
        </Notice>
      )}
    </Stack>
  );
}
export function FieldExamples() {
  return (
    <Stack>
      <TextField
        label="트레이너 이름"
        placeholder="이름을 입력하세요"
        hint="최대 12자"
        maxLength={12}
      />
      <TextField
        labelHidden
        fieldClassName="w-full"
        label="방 코드"
        readOnly
        value="ABC123"
        action={<Button disabled>복사</Button>}
      />
      <TextField label="방 이름" error="방 이름을 입력해 주세요." />
    </Stack>
  );
}
