/** The page on this Mac. */
import { render } from "preact";
import { moveWindow } from "./app";
import { Root } from "./root";
import { Settings } from "./start";

moveWindow();
/** The app's Settings are a page of their own. No project can have this name. */
render(location.pathname === "/-/settings" ? <Settings /> : <Root />, document.getElementById("app")!);
