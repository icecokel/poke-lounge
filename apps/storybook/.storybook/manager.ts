import { addons } from "storybook/manager-api";
import { create } from "storybook/theming";

addons.setConfig({
  layoutCustomisations: {
    showPanel: state => (state.storyId === "overview--catalog" ? false : undefined),
  },
  theme: create({
    base: "light",
    brandTitle: "Poke Lounge UI",
    brandUrl: "./",
    brandTarget: "_self",
    colorPrimary: "#265947",
    colorSecondary: "#27654f",
    appBg: "#f6f8f3",
    appContentBg: "#f6f8f3",
    textColor: "#193930",
    barSelectedColor: "#24604c",
  }),
});
