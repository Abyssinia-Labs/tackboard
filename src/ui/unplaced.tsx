/**
 * Something was said on a phone while this Mac was away, and there was no place for it here any more. The phone had shown it as
 * sent, so it isn't dropped without a word: the person sees what it was, and can take the words along.
 */
import { useEffect, useState } from "preact/hooks";
import { copy } from "./app";
import type { Phones } from "./devices";
import { api } from "./lib";

const WHY = { archived: "That is archived, so no agent got it.", empty: "That has no boards any more, so no agent got it.", gone: "That isn’t on this Mac, so no agent got it.", away: "What it’s about hasn’t arrived from your other Mac yet. The comment goes there by itself once it has.", deleted: "It was changed on the phone after the comment was deleted here, so no agent got it.", late: "It was changed on the phone after the comment was sent or changed here, so no agent got these words." };
export function Unplaced() {
  const [all, set] = useState<Phones["unplaced"]>([]), [did, copied] = useState<string | null>(null);
  useEffect(() => {
    let late = 0, on = true; const look = () => void api<Phones>("phones").then(p => { if (on) set(p.unplaced); }, () => {}), soon = () => { late ||= window.setTimeout(() => { late = 0; look(); }, 300); };
    look(); addEventListener("changed", soon); return () => { on = false; clearTimeout(late); removeEventListener("changed", soon); };
  }, []);
  const u = all[0]; if (!u) return null;
  return <div class="slip lone-words"><p><b>A comment from {u.from}{u.about && <> on {u.about}</>}</b>{all.length > 1 && ` (1 of ${all.length})`}</p><p>{WHY[u.why]}</p><blockquote>{u.text}</blockquote>
    <div class="does"><button type="button" class="btn main" onClick={() => void Promise.resolve().then(() => copy(u.text)).then(() => copied(u.id), () => {})}>{did === u.id ? "Copied" : "Copy it"}</button><button type="button" class="btn quiet" onClick={() => void api<Phones>("phone-words-seen", { id: u.id }).then(p => set(p.unplaced), () => {})}>Delete</button></div></div>;
}
