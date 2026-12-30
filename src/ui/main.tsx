/** The page on this Mac. */
import { render } from "preact";
import { moveWindow } from "./app";
import { Opened } from "./opened";
import { PhonesPage } from "./phones";
import { Root } from "./root";
import { Settings } from "./start";
import { Unplaced } from "./unplaced";
import { way } from "./wire";

moveWindow(); way.Corner = Unplaced;
/** The app's Settings and its Phones are pages of their own, and so is what a link leaves behind when the app opened it. No project can have this name. */
const at = location.pathname; render(at === "/-/settings" ? <Settings /> : at === "/-/phones" ? <PhonesPage /> : /^\/-\/open(\/|$)/.test(at) ? <Opened /> : <Root />, document.getElementById("app")!);
