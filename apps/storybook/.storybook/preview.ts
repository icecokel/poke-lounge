import { decorators } from "./decorators";
import "../../web/src/app/globals.css";

export default {
  parameters: {
    layout: "fullscreen",
    options: {
      storySort: {
        order: [
          "Overview",
          "Foundations",
          "Layout",
          "Actions",
          "Forms",
          "Navigation",
          "Feedback",
          "Game",
          "Patterns",
        ],
      },
    },
  },
  decorators,
};
