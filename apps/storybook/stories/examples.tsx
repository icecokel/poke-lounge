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
  Divider,
  IconButton,
  Inline,
  ItemList,
  Notice,
  Overlay,
  PageLayout,
  Panel,
  PartySlot,
  RoomRow,
  SectionHeader,
  SelectField,
  Stack,
  Switch,
  Text,
  TextField,
  TopBar,
} from "../ui";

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
  "zephyr",
  "hive",
  "plain",
  "fog",
  "storm",
  "mineral",
  "glacier",
  "rising",
].map((key, i) => ({
  name: ["비행", "곤충", "레귤러", "팬텀", "쇼크", "스틸", "아이스", "라이징"][i] + "배지",
  image: "/badges/" + key + ".png",
  earned: i < 5,
}));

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
        <Divider />
        {children}
      </Stack>
    </Panel>
  );
}
export function SettingsSheet() {
  return (
    <Overlay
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
        <Button onClick={() => setMessage("준비를 선택했습니다.")}>
          <Check />
          준비
        </Button>
        <ConfirmDialog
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
        <Notice tone="success" onDismiss={() => setMessage("")}>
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
      <Inline gap={5}>
        <Switch label="배경 음악" defaultChecked />
        <Checkbox label="AI 채우기" defaultChecked />
      </Inline>
    </Stack>
  );
}
export function PartyExamples() {
  return (
    <ItemList>
      <PartySlot
        name="치코리타"
        level={16}
        hp={42}
        maxHp={48}
        sprite="/sprites/152.png"
        status={<Badge tone="success">풀</Badge>}
      />
      <PartySlot
        name="브케인"
        level={14}
        hp={16}
        maxHp={41}
        sprite="/sprites/155.png"
        status={<Badge tone="danger">불꽃</Badge>}
      />
      <PartySlot
        name="리아코"
        level={15}
        hp={9}
        maxHp={45}
        sprite="/sprites/158.png"
        status={<Badge tone="info">물</Badge>}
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
    <PageLayout
      header={<TopBar title="방 만들기" leading={<Plus />} actions={<SettingsSheet />} />}
      footer={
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
      }
    >
      <Stack key={resetKey} onChange={() => setSaved(false)}>
        <RoomOptions />
        {saved && <Notice tone="success">설정을 확인했습니다.</Notice>}
      </Stack>
    </PageLayout>
  );
}

export function PartyExample() {
  return (
    <PageLayout
      header={
        <TopBar
          title="내 파티"
          leading={<Shield />}
          actions={<Badge tone="warning">3 / 6</Badge>}
        />
      }
    >
      <Stack>
        <PartyExamples />
        <SectionHeader title="체육관 배지" action={<Text size="small">5 / 8</Text>} />
        <BadgeCase badges={medals} />
      </Stack>
    </PageLayout>
  );
}
export function DirectoryExample() {
  const [selected, setSelected] = useState("");
  return (
    <Stack>
      <RoomRow
        title="느긋한 모험"
        detail="클래식 · 3분"
        count={3}
        capacity={8}
        action={
          <Button size="small" variant="primary" onClick={() => setSelected("느긋한 모험")}>
            선택
          </Button>
        }
      />
      <Divider />
      <RoomRow
        title="랜덤 대결"
        detail="랜덤 · 90초"
        count={8}
        capacity={8}
        action={
          <Button size="small" disabled>
            마감
          </Button>
        }
      />
      {selected && (
        <Notice tone="success" onDismiss={() => setSelected("")}>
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
      <SelectField label="언어">
        <option>한국어</option>
        <option>English</option>
        <option>日本語</option>
      </SelectField>
      <TextField label="방 이름" error="방 이름을 입력해 주세요." />
    </Stack>
  );
}
