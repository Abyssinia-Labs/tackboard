/** Where the page itself is. */
export const SITE = "https://tackboard.sh/";
/** Where the page leads. The one place to change when an address does. */
const REPO = "https://github.com/Abyssinia-Labs/tackboard";
export const LINKS = {
  source: REPO,
  build: `${REPO}#readme`,
  problem: `${REPO}/issues`,
  /** The app, always the newest release: every one names its file Tackboard.zip. */
  download: `${REPO}/releases/latest/download/Tackboard.zip`,
};
/** The page shows this command once the tap has Tackboard. Until then it wouldn't work, so it stays off. */
export const BREW = "brew install abyssinia-labs/tap/tackboard", TAPPED: boolean = false;
export const WISH = "Design a settings page for my app on Tackboard";
