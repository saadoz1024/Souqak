"use client";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/catalog";
import { problemWords, refused, type Doing, type Told } from "../../lib/my-account";
import { goneBy, type Gone } from "./account-frame";
import { moved } from "./question";

/** A list of the person's or the store's own things, as W049, W050 and /vendor/returns show it. One change at a time. The list is read again before a refusal is
 * said, and nothing private stays on the page once the account is another one. */
export function useOwnList<List, Item>({ first, lang, doing, title, reread }: {
  first: List | null;
  lang: Locale;
  doing: Doing;
  /** The id of the heading over the list. It gets the keyboard's place after a refusal. */
  title: string;
  /** The list as the server has it now, after a change of `id` was refused. Null when it could not be read. */
  reread: (id: string) => Promise<List | null>;
}) {
  const [list, setList] = useState(first);
  /** The one that the open question is about. */
  const [asked, ask] = useState<Item | null>(null);
  const [note, setNote] = useState<{ good: boolean; words: string } | null>(null);
  /** The id of the one that is being changed. */
  const [busy, setBusy] = useState<string | null>(null);
  const [gone, setGone] = useState<Gone | null>(null);
  const working = useRef(false), next = useRef<string | null>(null);
  // The button that was pressed may have left the page, and the keyboard's place with it.
  useEffect(() => {
    if (next.current) document.getElementById(next.current)?.focus();
    next.current = null;
  }, [list, note]);

  /** Another button may lie under the pointer now. */
  const put = (now: List) => { setList(now); moved(); };
  const lose = (why: Gone) => { setList(null); ask(null); setNote(null); setGone(why); };
  const say = (focus: string, good: boolean, words: string) => { next.current = focus; setNote({ good, words }); };

  /** `focus` and `words`: what gets the keyboard's place and what is said when it is done. `about`: what a refusal is about. */
  async function change(id: string, act: () => Promise<Told<List>>, focus: string, words: string, about = doing) {
    if (working.current) return;
    working.current = true; setBusy(id); setNote(null);
    const told = await act();
    const why = refused(told) ? goneBy(told.problem) : null;
    const now = !refused(told) ? told.value : why ? null : await reread(id);
    // All in one step: the question must be gone before the keyboard gets its new place.
    working.current = false; setBusy(null); ask(null);
    if (why) return lose(why);
    if (now !== null) put(now);
    if (refused(told)) say(title, false, problemWords(told, about, lang, now !== null)); else say(focus, true, words);
  }

  return { list, asked, ask, note, quiet: () => setNote(null), busy, gone, put, lose, say, change };
}
