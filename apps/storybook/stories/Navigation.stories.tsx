import { Plus, Users } from "lucide-react";
import { Panel, Tabs } from "@ui-kit";
import { DirectoryExample, RoomOptions } from "./examples";
export default { title: "Navigation/Tabs", parameters: { width: "compact" } };
export const RoomTabs = {
  name: "방 만들기와 참여",
  render: () => (
    <Panel>
      <Tabs
        keepMounted
        label="방 메뉴"
        defaultValue="create"
        items={[
          { value: "create", label: "방 만들기", icon: <Plus />, content: <RoomOptions /> },
          {
            value: "join",
            label: "방 참여",
            triggerProps: { "data-tab": "join" },
            panelProps: { "data-panel": "join" },
            icon: <Users />,
            content: <DirectoryExample />,
          },
          { value: "recent", label: "최근", disabled: true, content: null },
        ]}
      />
    </Panel>
  ),
};
