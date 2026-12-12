import type { Preview } from "@storybook/react-vite";
import { Screen, Container } from "@ui-kit";
export const decorators: Preview["decorators"] = [
  (Story, context) => (
    <Screen>
      <Container width={context.parameters.width ?? "regular"}>
        <Story />
      </Container>
    </Screen>
  ),
];
