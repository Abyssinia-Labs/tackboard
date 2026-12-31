/** The page on this Mac. */
import { render } from "preact";
import { moveWindow } from "./app";
import { DevicesPage } from "./devices";
import { Opened } from "./opened";
import { Root } from "./root";
import { Settings } from "./start";
import { Unplaced } from "./unplaced";
import { way } from "./wire";

moveWindow(); way.Corner = Unplaced;
/** The app's Settings and your other devices are pages of their own, and so is what a link leaves behind when the app opened it. No project can have this name. */
const at = location.pathname; render(at === "/-/settings" ? <Settings /> : at === "/-/devices" || at === "/-/phones" ? <DevicesPage /> : /^\/-\/open(\/|$)/.test(at) ? <Opened /> : <Root />, document.getElementById("app")!);
