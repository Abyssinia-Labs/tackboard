/** What is left in the browser after a link went on to the Mac app. */
import { useEffect } from "preact/hooks";

/** The tab gets the design's own address at once, so loading it again, or bringing it back later, shows the design here and leaves the app alone. */
export function Opened() {
  useEffect(() => { history.replaceState(null, "", (location.pathname.replace(/^\/-\/open/, "") || "/") + location.search); document.title = "Opened in Tackboard"; }, []);
  return <main class="own start"><h1>Opened in the Tackboard app</h1><p>You can close this tab.</p>
    <button type="button" class="big" onClick={() => location.reload()}>Stay in the browser</button>
    <p class="fine">Links can always stay in the browser: turn off “Open links in this app” in Tackboard’s Settings.</p></main>;
}
