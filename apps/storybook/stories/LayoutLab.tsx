import { useState } from "react";
import { Columns2, LayoutGrid, Rows3 } from "lucide-react";
import {
  Stack,
  Panel,
  ChoiceGroup,
  Split,
  Grid,
  Container,
  Inline,
  Text,
  Heading,
  MediaFrame,
  ItemList,
  ListRow,
  Badge,
  ScrollArea,
  SectionHeader,
} from "@ui-kit";

export function ListExample({ maxHeight = 184 }: { maxHeight?: number } = {}) {
  return (
    <Panel padding={4}>
      <Stack>
        <SectionHeader title="진행 순서" action={<Badge>ItemList</Badge>} />
        <ScrollArea label="진행 순서" maxHeight={maxHeight}>
          <ItemList>
            {["방 만들기", "첫 파트너 선택", "마을 탐험", "토너먼트", "최종 결과"].map(
              (item, i) => (
                <ListRow
                  key={item}
                  title={<Heading level={3}>{item}</Heading>}
                  leading={<Badge tone="success">0{i + 1}</Badge>}
                  description={
                    [
                      "초대할 친구들과 규칙을 정해요.",
                      "함께할 포켓몬을 골라요.",
                      "야생 포켓몬을 만나 동료로 만들어요.",
                      "친구와 실력을 겨뤄요.",
                      "세 라운드의 순위를 확인해요.",
                    ][i]
                  }
                />
              ),
            )}
          </ItemList>
        </ScrollArea>
      </Stack>
    </Panel>
  );
}
export function LayoutLab() {
  const [layout, setLayout] = useState("split");
  const [width, setWidth] = useState("wide");
  const image = (
    <Stack gap={3}>
      <MediaFrame>
        <img alt="단풍이 물든 마을" src="/landscape/autumn-village.webp" />
      </MediaFrame>
      <Inline justify="space-between">
        <Heading>마을 탐험</Heading>
        <Badge>MediaFrame</Badge>
      </Inline>
    </Stack>
  );
  const list = <ListExample maxHeight={width === "wide" ? 360 : 220} />;
  return (
    <Stack gap={5}>
      <Panel padding={4}>
        <Grid min={320} gap={5}>
          <ChoiceGroup
            label="컨테이너 최대 너비"
            value={width}
            onChange={setWidth}
            options={[
              { value: "compact", label: "456px" },
              { value: "regular", label: "720px" },
              { value: "wide", label: "1088px" },
            ]}
          />
          <ChoiceGroup
            label="배치"
            value={layout}
            onChange={setLayout}
            options={[
              { value: "stack", icon: <Rows3 />, label: "Stack" },
              { value: "grid", icon: <LayoutGrid />, label: "Grid" },
              { value: "split", icon: <Columns2 />, label: "Split" },
            ]}
          />
        </Grid>
      </Panel>
      <Container width={width === "compact" ? "compact" : width === "regular" ? "regular" : "wide"}>
        <Stack gap={3}>
          <Text tone="muted">
            {layout === "split"
              ? "본문과 목록을 2대 1로 배치하고, 너비가 620px 미만이면 한 열로 바꿉니다."
              : layout === "grid"
                ? "각 열의 너비가 300px 이상이면 두 열로 배치합니다."
                : "본문 아래에 목록을 배치합니다."}
          </Text>
          {layout === "split" ? (
            <Split main={image} aside={list} />
          ) : layout === "grid" ? (
            <Grid min={300}>
              {image}
              {list}
            </Grid>
          ) : (
            <Stack>
              {image}
              {list}
            </Stack>
          )}
        </Stack>
      </Container>
    </Stack>
  );
}
