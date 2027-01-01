# Tackboard

A design canvas on your Mac that any coding agent can draw on. Ask Claude Code, Codex or another agent for a design, and it draws every screen on a board. You look, click on what you'd change, and send all your comments at once. When you like it, the same agent builds it in your app and shows you what came out different.

<img src="site/pics/look-light.webp" width="1040" alt="A design in Tackboard: an order page for a bakery on three boards, for a desktop, a phone and in the dark, with the list of boards beside them.">

Your designs stay on your Mac, and there is no account. If you like, [your phone can open them](#on-your-phone), and [your other Mac](#on-your-other-mac) can have the same boards.

## Get it

[Download the app](https://github.com/Abyssinia-Labs/tackboard/releases/latest), or use Homebrew:

```sh
brew install abyssinia-labs/tap/tackboard
```

It needs macOS 15 or later on Apple silicon, and Chrome, Chromium, Edge or Brave to draw pictures of boards for your agents.

Open it, tick the agents you use, and start your agent again. Then ask for something: "Design a settings page for my app on Tackboard".

## Run it from the source

You need [Bun](https://bun.sh).

```sh
bun install
bun run build
bun src/cli.ts start
```

- It runs in the background at http://tackboard.localhost:4519. `bun src/cli.ts stop` stops it. A second copy on the same designs is refused.
- `bun src/cli.ts setup` prints how to connect Claude Code, Codex and others. It changes nothing by itself.
- Designs are kept in `~/Library/Application Support/Tackboard`. Set `TACKBOARD_HOME` and `TACKBOARD_PORT` for a copy to play with.
- After changing the page, run `bun run build`, then stop and start it again. Open pages offer to refresh.
- Behind a proxy, set `TACKBOARD_URL` to the public address. Links for people always go to a name: when that address is plain `localhost`, they say `tackboard.localhost`.

## The Mac app

`bun run app` makes `out/Tackboard.app`. It has Tackboard inside, so whoever opens it needs neither Bun nor a terminal. It is signed for the Mac it was made on, unless `TACKBOARD_SIGN` names a certificate. Making it needs Xcode.

- **The first time**, it finds Claude Code and Codex and connects the ones you choose, through their own `mcp add` commands. For Claude Code it adds the two hooks as well. Everything else in their settings stays. Settings (⌘ ,) lets go of them again.
- **Claude Code in T3 Code.** T3 Code ends an agent's program two minutes after each turn, so nothing of it waits for a comment here. Your comment goes to its thread instead and starts the next turn there. In the middle of a turn it waits for the end, unless the agent uses Tackboard before that: then it is told at once. While the agent waits for your answer in T3 Code, nothing is sent, because it would be taken for that answer. If T3 Code is closed, the comment goes out when it is open again. If T3 Code doesn't say whether it took a comment, Tackboard tells you so and doesn't send it a second time by itself; **Send again** does. Nobody needs T3 Code; without it nothing of this is used. This is for Claude Code only. Codex has a queue of its own.
- **Agents can draw while it is closed.** The app writes `~/Library/LaunchAgents/dev.abyssinia.tackboard.plist`, so macOS starts the service when you log in and again after a crash. Turn off **Stay ready for my agents** and the file goes away, and quitting stops everything. Turn it off before you delete the app.
- **If Tackboard runs already**, from its source for example, the app opens that one, starts nothing of its own and leaves it on when you quit. When that one has been gone for 15 seconds, the app starts its own.
- The number on the Dock icon is how many boards wait for you. Built pages you never checked stop counting once their design is finished. A notification comes only while you look at something else, and there is only ever one: a new one takes its place. A question always makes a sound. Finished boards and built pages make one the first time, and after that the notification only counts on until you are back.
- **A link from an agent opens in the app.** It is still a web address, `http://tackboard.localhost:4519/-/open/<project>/<design>`, because many programs open nothing else. Your browser opens it, the service passes it on to the app, and the tab offers to stay in the browser. Turn off **Open links in this app** in Settings to keep such links in the browser. Only a link you click in another program does this: a website can't bring the app to the front, and the same address without `/-/open` stays in the browser.
- In a browser, a button in the list of designs opens the same place in the app. It uses `tackboard://open/<project>/<design>/<board>`.
- **New versions.** The downloaded app asks GitHub once a day whether there is one, and you decide when to install it. **Check for Updates…** in the menu asks at once, and Settings turns the daily look off. It takes only what was signed with Tackboard's own key. The app starts again, and its service with it; your designs stay as they are. Version 0.2.0 can't do this yet, so replace that one by hand. An app you made yourself never looks, or it would be replaced by one you didn't make.

`mac/Sources` is the window, the Dock and the service around the page; the page is the same as in a browser and asks the app for the rest through `src/ui/app.ts`. The app answers only Tackboard's own page, never what runs in a board. `mac/icon.swift` draws the icon.

To try things without touching your designs or your agents' settings: `TACKBOARD_PORT=<a free port> sh mac/build.sh --practice <folder>`. That app has another name, and everything it writes is in that folder, except for its login file, `dev.abyssinia.tackboard.practice.plist`. Turn off **Stay ready for my agents** in it before you delete it.

### Making a release

1. Raise `version` in `package.json`, commit, and write what is new in a Markdown file. The app shows that text to people before they install.
2. `sh mac/release.sh <notes.md>` signs the app, has Apple check it, and leaves `Tackboard.dmg`, `Tackboard.zip` and `appcast.xml` in `out/release`. It publishes nothing. It needs Python 3.10 or later, for the disk image. The secrets come from Kist, a vault on this Mac; the script names them.
3. Publish all three files with the command it prints. `Tackboard.dmg` is what people download. Installed apps read `appcast.xml` from the newest release and update from the zip, so a release without them stops updates until the next one.
4. Put the version and the checksum it prints into the Homebrew entry.

The private half of the update key signs every version, and `mac/update-key.pub` is the public half that goes into the app. Lose the private one, and installed apps can't be updated any more.

`sh mac/dmg.sh <Tackboard.app> <Tackboard.dmg>` makes only the disk image, from any build. `mac/window.swift` draws the window behind the icons, and `mac/window.py` says where they are.

To try an update, set `TACKBOARD_FEED` to an address on your Mac and `TACKBOARD_UPDATE_KEY` to the public half of a key from `swift mac/key.swift new`, make a practice app, and write its list with `mac/feed.sh`.

## Finding your way

The sidebar shows one level at a time: every design, one project, the boards of a design, or its versions. What you pick fills the rest. An orange dot means it's your turn, and blue is what you haven't seen: a **New** label on designs and boards you never opened, a blue dot on boards that changed since. At the bottom it says which agents are on the design.

Close the sidebar to give the boards its room. What stays is a narrow strip with the next one that needs you, and what is said about the open board shows beside it when it's your turn. Your choice is remembered. In a small window the list slides over the page instead.

One design holds the screens of one feature. The agent names it by what changes for you, says it in a sentence, and picks up to five screens to look at first, with what to look at on each. The first page has a row for each feature: what needs you first, then what changed last. A project's own page also has what is done.

In a design, **Look at first** is large and on top, and **Other sizes and states** is small below. Only the screens to look at first count as new. The others say so when they change after you opened them. You can put a board in the first part or take it out from its three dots, and the agent leaves that as you set it.

**Move to another group**, also there, takes a board with its history and its comments to another design of the project, or to a new one. Old links lead to where it is now. With a second Mac connected, a board stays in its group for now. **Mark as done**, beside a design's name, takes it off the first page; it stays under its project, and opens again when an agent draws on it.

The three dots beside the name of a project, a design or a board also rename or archive it. A new name leaves its address as it was, so links and agents still find it. What you archive leaves the lists, the search and Space, and agents are told so when they try to draw on it. Nothing is deleted: **Archive**, at the end of the first page, brings it back.

| Key | |
| --- | --- |
| Space | The next thing that needs you here, then new boards, then other designs |
| R | Hand the design over to be built, when the button at the bottom offers it |
| ⏎ | Add your comment to the review, or press the button marked ⏎ |
| ↑ ↓ | Board by board |
| Esc | Up a level |
| S | Close or open the sidebar |
| B | Before the change, or the design and the built page; hold it to peek |
| 1 2 | Pick a version or an answer |
| 0 | Fit the window, or actual size |
| U | Use the board: click around in it |
| C | Comment from the keyboard; arrows choose where. Beside all boards: comment on all of them. While you use a board: comment on what the pointer is on |
| ⌘ K | Find anything |
| ⌘ ⏎ | Send your whole review to the agent |
| ⌘ Z | Undo what the notice says, or what you last decided on this design |
| ? | Show these keys |

The page shows the same list: press `?`, or the button under a board. Both come from `src/ui/keys.ts`.

Click anything on a board to comment on it, or drag over an area. A board grows to fit the window, up to 150% (a phone screen up to 125%), and stands in the middle of the space it has.

**Your review goes out together.** `⏎` adds a comment, and so does clicking on something else or leaving the board. The agent gets nothing until you press **Send** (`⌘ ⏎`), which also takes the words you are still writing. What you added stands under its board in the sidebar, on every board: click a line, or its number on the board, to change or delete it, or to keep it as a note just for you. Space never sends. When you have seen every board, Send takes the place of the big button.

Each comment goes to whoever drew its board. The line **To** above Send picks somebody else for all of them, or copies them as text for a chat that isn't connected. Everything arrives as one message. It also names the boards you saw and said nothing about, so the agent leaves those alone, without calling that approval. **Undo** in the notice takes it all back. The line of the agent says how far it is: "2 of 5 done".

**Keep** counts at once. **Not yet** joins your next review with what you say. Only an answer to an agent's question goes out by itself, because the agent waits for it. If you leave with comments unsent, they are kept, and the first page and your other designs say how many are still to send.

In a very wide window, boards that belong together and fit side by side at full size are shown that way, and you comment on any of them. Space goes on to the next group.

To say something once for the whole design, press **Comment on all boards** under them, or `C`. Every board goes along, and a click leaves one out. The agent answers once and says which boards it changed. `B` then shows all of them as they were and as they are, and you decide once.

What you write is there after a reload. `Esc` or the cross closes the box and says that your words are kept: Undo brings them back at once, and commenting on the same thing brings them back later. Replies, and the note to the agent that builds, are kept the same way.

Space finishes the design you are in first: what needs you, then the boards you haven't seen. After that come other designs that need you, and then what you skipped. If an agent changes something you skipped, it comes back sooner. While Space still has something here, a line above the button says what needs you in other designs, and pressing it goes there now.

What you keep, choose or delete can be undone, in the notice right after or later under **Decided** on its board. Without a notice, ⌘ Z reaches back an hour. If an agent changed the same part since, Tackboard says so and changes nothing. What is archived has to be brought back first.

Until an agent has a comment, **Edit** changes what you sent. It stays about the same boards; to say it about others, delete it and write it again. After that, **Add to it** sends more. **Take back** withdraws the comment either way, and an agent that has it is told to leave it. A comment you took back is under **Decided**, where you can undo that too.

When an agent changes a board by itself, opening it says what is different since you last looked. Point at a line to see where, or press `B` for the board as it was.

The tab's title counts the boards that need you. After your first comment Tackboard asks once whether you want a notification when an agent needs you: a question, a finished comment, two versions or a built page. None come while you look at Tackboard, and several things are one notification that says how many. The switch is under the agents at the bottom of the sidebar.

**Close version** keeps every board as it is, under a name you give it, and the next version goes on from there. You find it under **Version** beside the design's name.

Boards whose names share the words before " · ", such as "First run · Phone" and "First run · Dark", are listed and shown together. `canvas_order` puts boards in order and says which to look at first, and once it has, those two parts take the place of the names. `canvas_open` gives a design its name and its sentence, and marks it done. Pictures from this Mac work by their full path: `<img src="/Users/…/logo.png">`.

## Using a board

Under a board you choose what a click does: **Comment** (`C`) or **Use** (`U`). In Use, clicks and typing go to the design: a button opens its menu, a link opens another board. **Start over** takes it back to how it was drawn.

Press `C` while the pointer is on something you opened, and the board holds still so you can comment on it. `Esc` goes back to using. The comment says how you got there, and the agent gets the same steps. When the change is there, Tackboard repeats them, so you see it where you asked for it, before and after. If a step no longer works, it stops there and says so.

A click that does nothing yet says so and outlines what does work for a moment. **Ask for it** starts a comment there.

A board works as far as its agent made it work. Its scripts run only in Use, in a frame that is shut off: once the board is drawn, and before any script starts, that frame loses the network, and Tackboard checks that it did. It has no access to Tackboard or to other designs. If a browser can't do that, the scripts don't run. This was tested in Chrome and in the Mac app.

One gap is known: a script can point its own frame at another address. The page there never loads, but Chrome looks the name up and connects first, so a script could put a few words you typed on the board into that name. Tackboard stops the board when that happens, and tells you. In the Mac app the frame can't leave at all. Don't type real passwords or private things on a board.

## Building it

When nothing is left to look at or answer, the button at the bottom of the sidebar says **Ready to build** (`R`). It opens a note to the agent. Every board goes along; click one to leave it out. The agent also gets which boards react when they are used, and what you settled in comments.

It builds in your own app, page by page, and shows a picture of each one as soon as it is there. **Design** and **Built page** under the board, or `B`, swap the two in the same place, and the words beside them say which one you see, whose it is and when it was taken. Where both fit at full size, they stand side by side. Keep the page, or click or drag on the picture to say what is off: the agent hears what the design has there and gets both pictures. When a page is hard to reach, it asks you instead.

The card lists what differs from the design and why. Point at a line to see the place in both. Tackboard compares the two pictures as well: what the agent left out is on the list and says so. When a page is laid out quite differently, naming single places would say nothing, so it tells you that instead.

Sent too early? Undo in the notice takes it back, and so does **Take back** at the bottom of the sidebar for as long as boards are still to be built. The agent is told to stop. Pages it has shown stay, the other boards are as they were before, and your note is there for the next time. Once the notice is gone, ⌘ Z leaves a build alone, so a stray key never stops one.

If a board changes after it was built, its line says **Not built yet**, and the button offers to build only that.

The pictures come from the agent, which runs your app. Tackboard can't check them, so **Open the page** is beside each one that has an address. When a picture shows sample data and not your running app, the agent says so, and so do the card and the line under it. Agents use `canvas_built` for this, also when you asked them to build something in a chat.

## On your other Mac

If you use Tackboard on more than one Mac, they can keep the same boards, comments and versions. They stay in step from anywhere, not only on one network, and up to four Macs can belong together.

1. In the app, open Settings (⌘ ,) on both Macs and choose **Connect a Mac** under Your other devices. macOS asks once whether Tackboard may look for others on your network.
2. Choose your other Mac in the list. Both show the same six digits. Compare them and choose **Connect** on both.
3. If it isn't in the list, choose **Use a code**. One Mac shows 16 letters and digits, and you type them on the other. This works everywhere, once, for 5 minutes.

What was on either Mac is on both then, and nothing is lost.

- **Projects are recognised by their repository**, also when the folder is somewhere else. Two copies of one repository on the same Mac become one project then, and agents in either folder find it. If there is no repository but the name is the same, Tackboard asks once whether it is the same project. Without the code on a Mac you can still look and comment there; an agent can draw once it has the folder.
- **An agent that starts before everything arrived is told so.** It hears which designs are still on their way and waits for them, and doesn't start over. Right after connecting it waits until the other Mac has said what it has. If the other Mac fell asleep before it had sent everything, the design says that its last changes are missing. They come when that Mac is back. **Go on without it** stops the waiting.
- **A comment goes to one agent, once**, on whichever Mac it works. If that Mac sleeps, the comment waits, or you give it to an agent here.
- **Both changed the same board?** Changes to different things are put together. For the same thing, both versions are kept and you pick.
- **A comment deleted on one Mac and answered or changed on the other** stays, so no words are lost.
- **What you looked at on one Mac isn't new on the other**, and a link opens the same board on both.
- **A built page** shows its picture on both. The page itself runs only where it was built. Pictures from a Mac's disk that a board uses go along.
- **A board stays in its group** while your Macs are connected, for now. Ask your agent to draw it in the other group too, then archive the first.
- **Only on this Mac**, in the menu of a project, keeps that project to itself. If it is on both already, both keep what they have, and changes stop passing.
- **Your phone** reaches whichever Mac is awake.
- **Disconnect**, in Settings, and that Mac gets nothing new from then on. The boards it has stay on it; nobody can delete them from afar.
- **An old link or number still leads to the same thing**, also when things on two Macs wanted the same one. An agent goes on with the one it knew, and hears that there are two when its address could mean either.
- **If you set a Mac back to an older copy** of its designs, it gets from the others what came after, and nothing that was done on it since is lost.
- **Two versions of Tackboard** go on sharing what both understand. The older one says when it needs an update.

Anybody on the same network whose app looks for other Macs can see your Mac's name and that it has Tackboard, never your projects. A Mac starts to announce itself the first time you choose Connect a Mac there, or on the page the app shows before you have connected an agent.

## On your phone

Agents often write to you on a phone, and a link to `tackboard.localhost` opens nothing there. Connect the phone once, and every design has a link that does.

1. In the app, open Settings (⌘ ,) and choose **Connect a phone** under Your other devices.
2. Point the phone's camera at the code and open the link it shows. The code works once, for 5 minutes.
3. Tap **Connect** and save the passkey the phone offers.

From then on, agents give you a link for the phone beside the one for the Mac. On the phone you can open designs, use boards, comment, reply and send your review. Keeping, choosing, building, renaming, archiving and exporting stay on the Mac, and so do its settings. The Mac refuses everything that isn't in [`src/phones/list.ts`](src/phones/list.ts), whatever the page asks for.

- **A link opens in the browser you connected**, and goes straight to the design. If that browser has forgotten the phone's key, or you use another one, the page asks "Is it you?" and the passkey brings the key back.
- **Apps that show links in a browser of their own** ask the same, once for each app. Some of those browsers can't use passkeys. The page then offers to open the link in Safari, or to copy it. This part was tried in the iPhone simulator, not yet on a real iPhone.
- **On a Mac**, a link for the phone offers to open the design in Tackboard there.
- **With more than one Mac**, whichever is awake answers. When we say "the Mac" here, it is any of them.
- **While the Mac sleeps**, what is open on the phone stays there. You can write and send, and your agent gets it when the Mac wakes. Once a comment may have reached a Mac, the phone can still send it, but you can only change or delete it again when the Mac shows it. What you changed or deleted on a Mac meanwhile stays as it is there. A page you leave open notices after about a minute that the Mac is gone. Under Your other devices, **Keep this Mac awake while it's plugged in** helps with that. On battery it does nothing, and a laptop with its lid closed still sleeps.
- **What you sent is never dropped without a word.** The server keeps it until the Mac has saved it. If the board was moved meanwhile, the comment goes along, and if it was archived, the comment goes to the whole design. If the design itself was archived, Tackboard on the Mac shows you the words, so that you can copy them.
- **Disconnect**, also there, locks a phone out at once. If the Mac isn't online just then, the phone still can't reach your designs: the Mac itself no longer knows it.
- A passkey is saved with your other passwords. If those are shared between your devices, as with iCloud Keychain, your other devices can use this connection too. Disconnect ends it for all of them.
- A phone's browser is connected to one Mac, or to those that belong together, at a time: the ones whose code it opened last.

### What our server sees

Your designs stay on your devices. On the way from one to another they pass through a small server, `go.tackboard.sh`, which only passes on what it can't read.

- **Locked from end to end.** Two devices agree on keys that nobody else has, with [HPKE](https://www.rfc-editor.org/rfc/rfc9180) (P-256, HKDF-SHA256, AES-128-GCM), using only the cryptography that browsers and Bun have built in. What is altered, repeated or out of order is refused.
- **The secret is in the code, after the `#`.** Browsers never send that part of an address to a server. The same goes for links: `go.tackboard.sh/#loaf/order-page` doesn't tell the server which design you opened.
- **What it does see:** that your devices belong together, their internet addresses, when each is connected, and how much passes between them and when. Not the designs, their names or your comments. It keeps random numbers for the devices, when each was last there, which of your Macs took a comment that only one agent may get (as a random number, for 90 days), and what waits for a sleeping device, locked, for up to 30 days. After that, two Macs catch up when both are awake. It writes no log of who calls. Cloudflare runs it and sees the same.
- **What it could do:** not pass something on, or be gone. It can't read, change or make up a comment. If it gave the same comment to both Macs, two agents could do the same work.
- **The weak spot.** The page on the phone comes from that server, too. Whoever controls the server could one day send a page that gives away what the phone shows. The locks protect you from someone who watches or copies what goes through, not from a server that hands out a false page. If that is too much for a design, don't connect a phone. Between two Macs there is no such page: both run the app you installed.
- **The six digits** come from a new key that each Mac makes for this, and the Mac that asks is bound to its key before it sees the other's. Somebody in between has one guess in a million. After three numbers that didn't match, it rests for ten minutes. That is why it matters that you compare them.

A Mac is connected to the server only while it has another device, or while you are connecting one. It opens no port, and Tackboard's own address on your Mac still answers nobody else.

### The server

`relay/` is that server, a Cloudflare Worker with one Durable Object for each group of devices. `src/wire/` is the encryption and the messages, for both ends, `src/phones/` the Mac's side for phones, and `src/macs/` everything between Macs. `mac/Sources/Near.swift` looks for others on the network. `bun run go:build` puts the phone's page in `out/go`. An open page notices a newer one and offers to refresh.

To try it on this Mac: `bun run go:build`, then `wrangler dev --config relay/wrangler.jsonc`, and start a test copy with `TACKBOARD_GO` set to the address it prints. A browser on this Mac, or the iPhone simulator, can then be the phone. A real phone needs the server at an address with https.

`wrangler deploy --config relay/wrangler.jsonc` puts it online, with `CLOUDFLARE_ACCOUNT_ID` set. To run one of your own, change the address in that file and set `TACKBOARD_GO` on the Mac. The limits are in `src/wire/relay.ts`: 8 phones and 4 Macs in a group, 256 KB for one message, 1 MB of comments waiting from phones, and 20 MB of changes waiting for each Mac.

## Disconnecting an agent

In the app, Settings (⌘ ,) disconnects the agents it connected. By hand, it is `claude mcp remove tackboard -s user` and `codex mcp remove tackboard`. If you added the two hooks to `~/.claude/settings.json` yourself, take them out there: they are the ones that run `hooks/claude.sh`.

## The website

`site/` is Tackboard's own page. `bun run site` shows it, on port 4520, while you work on it, and `bun run site:build` puts it in `out/site`, as plain files for any host. It is served at [tackboard.sh](https://tackboard.sh) by Cloudflare: `wrangler deploy --config site/wrangler.jsonc` after a build puts it there, with `CLOUDFLARE_ACCOUNT_ID` set. It takes its colours and its pin from the app's styles. `bun run site:pics` retakes its pictures of the app, with a made-up bakery, and those between them that the parts move through. The picture at the top is `site/scene.ts`, and what moves in it `site/play.ts`; how the other parts come in is `site/parts.ts`. All of it stands still for whoever asked their computer for less motion. Its own address, and where its links and the download lead, is in `site/links.ts`. `site/card.jpg` is what a chat shows for a link to it: the top of `site/pics/send-light.webp`, at 1200 by 630. `site/touch.png` is the icon an iPhone shows for it, 180 by 180.

## Working on it

`bun test` checks everything, `bun run check` the types. `bun bench/run.ts load`, `crowd` and `crash` measure many agents, one shared board, and hard kills; `bench/watched.ts` measures an open page while agents draw. `bench/seed.ts` and `bench/story.ts` fill a test copy. `bun run program <file>` makes the one program that is inside the Mac app.

Port 4519 belongs to the Tackboard you use, and agents look for it there. A copy to work on is at 4520, with designs of its own in `.dev`: `bun run dev`. [Portmates](https://github.com/Abyssinia-Labs/portmates) runs several of them side by side, one for each worktree: `portmates start --wait`, with the port in `portmates.json`.

The tests need macOS and Chrome. They use designs and agents' settings of their own, never yours.

## Licence

[MIT](LICENSE). What Tackboard contains from others is in [THIRD-PARTY.md](THIRD-PARTY.md).
