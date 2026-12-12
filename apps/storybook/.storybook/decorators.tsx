import type { Preview } from "@storybook/react-vite";
import { Screen, Container } from "../ui";
export const decorators: Preview["decorators"] = [
  (Story, context) => (
    <Screen lang="ko">
      <Container width={context.parameters.width ?? "regular"}>
        <Story />
      </Container>
    </Screen>
  ),
];
