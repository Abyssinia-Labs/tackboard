/** The page on this Mac. */
import { render } from "preact";
import { moveWindow } from "./app";
import { PhonesPage } from "./phones";
import { Root } from "./root";
import { Settings } from "./start";

moveWindow();
/** The app's Settings and its Phones are pages of their own. No project can have this name. */
const at = location.pathname; render(at === "/-/settings" ? <Settings /> : at === "/-/phones" ? <PhonesPage /> : <Root />, document.getElementById("app")!);
