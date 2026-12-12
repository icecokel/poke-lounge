import { Grid, Heading, Panel, Stack, Text, Inline } from "@ui-kit";
const colors = [
  "ink",
  "ink-muted",
  "line",
  "canvas",
  "paper",
  "soft",
  "forest",
  "gold",
  "butter",
  "danger",
  "danger-soft",
  "info-soft",
  "focus",
] as const;
export function Palette() {
  return (
    <Panel>
      <Stack>
        <Heading>색상</Heading>
        <Grid min={106}>
          {colors.map(name => (
            <Stack gap={2} key={name}>
              <div
                style={{
                  height: 52,
                  background: `var(--color-${name})`,
                  border: "1px solid var(--color-line)",
                  borderRadius: "var(--pl-kit-radius)",
                }}
              />
              <code>--color-{name}</code>
            </Stack>
          ))}
        </Grid>
      </Stack>
    </Panel>
  );
}
export function Typography() {
  return (
    <Panel>
      <Stack>
        <Heading level={1}>포케 라운지</Heading>
        <Heading>첫 파트너 선택</Heading>
        <Heading level={3}>함께할 포켓몬</Heading>

        <Text>배지를 모아 리그에 도전하세요.</Text>
        <Text size="small" tone="muted">
          준비가 끝나면 다음 단계로 이동합니다.
        </Text>
        <Text tone="danger">이미 사용 중인 이름입니다.</Text>
      </Stack>
    </Panel>
  );
}
export function Spacing() {
  return (
    <Panel>
      <Stack>
        <Heading>간격</Heading>
        {[0, 4, 8, 12, 16, 24, 32].map((size, i) => (
          <Inline gap={4} key={i}>
            <code>--pl-kit-space-{i}</code>
            <span
              style={{
                background: "var(--color-forest)",
                width: `var(--pl-kit-space-${i})`,
                height: 16,
              }}
            />
            <Text size="small">{size}px</Text>
          </Inline>
        ))}
      </Stack>
    </Panel>
  );
}
export function Foundations() {
  return (
    <Stack>
      <Palette />
      <Grid min={300}>
        <Typography />
        <Spacing />
      </Grid>
    </Stack>
  );
}
