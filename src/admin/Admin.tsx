import { canOpenWorkspaceView } from "../../shared/team";
import { TeamContext } from "../auth/TeamContext";
import { AuthorProfileProvider } from "../profile/AuthorProfileContext";
import ConfirmDialog from "./ConfirmDialog";
import AdminDialog from "./AdminDialog";
import AdminNotice from "./AdminNotice";
import AdminPage from "./AdminPage";
import AdminSidebar from "./AdminSidebar";
import AdminTopbar from "./AdminTopbar";
import { themeStyle } from "./post-utils";
import { useAdminController } from "./useAdminController";
import "../editor/editor-button-states.css";

export default function Admin(props: Parameters<typeof useAdminController>[0]) {
  const state = useAdminController(props);
  const designing = fullPageDesigner(state);
  return (
    <TeamContext.Provider value={{ role: props.role || "owner", user: props.user, primaryOwner: props.primaryOwner ?? !props.user }}><AuthorProfileProvider><div
      className={`app-shell ${state.mobile ? "sidebar-open" : ""}`}
      style={themeStyle(state.theme)}
    >
      {!designing && <>
        {state.navigationSidebar.narrow && state.navigationSidebar.open && (
          <button
            className="navigation-backdrop"
            aria-label="Dismiss navigation"
            onClick={state.navigationSidebar.close}
          />
        )}
        <AdminSidebar state={state} />
      </>}
      <main className={designing ? "main-workspace design-workspace" : "main-workspace"}>
        {!designing && <AdminTopbar state={state} />}
        <AdminNotice state={state} duration={designing ? 2600 : undefined} />
        <AdminPage state={state} />
      </main>
      <AdminDialog state={state} />
      <ConfirmDialog confirmation={state.confirmation} />
    </div></AuthorProfileProvider></TeamContext.Provider>
  );
}

function fullPageDesigner(state: ReturnType<typeof useAdminController>) {
  return state.view === "designer" && canOpenWorkspaceView(state.role, state.view);
}
