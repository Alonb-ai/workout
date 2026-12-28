---
name: clean-ui
description: The project's 20 rules against AI-looking UI (needless text, eyebrows, glow, gradients, side stripes, emoji icons, badge noise, too many font sizes, nested modals, layout shift). Use before building or changing any screen, component or UI text in Iron Track, and when asked to review, audit, simplify or clean up a design. Hebrew triggers - עיצוב, מסך, ניקוי, נראה כמו AI, ביקורת עיצוב.
---

# Clean UI

Alon's standing rules (2026-12-27). They remove what makes an interface look
machine-made. Default move: **delete**. Add only what the user would miss.

These rules win over the visual style of the other design skills and over older
patterns in this repo. They never win over `CLAUDE.md`'s data-safety rules, the
44 px touch targets, or accessible names (`aria-label`s are read by VoiceOver and
by the E2E tests: hide visible text, keep the name).

## Text

1. **Delete every text the screen works without.** A field labelled "תאריך" needs
   no line explaining dates. Keep a sentence only if it prevents a mistake, a loss
   of data, or a dead end.
2. **Plainest word wins.** "אחסון", not "מקום לנשום". No slogans, no jargon the
   user did not bring ("Backend URL" is not for a trainee).
3. **A button says what it does.** "שמור אימון", not "שמור"; "מחק תוסף", not
   "אישור". The dialog title does not excuse a vague button.
4. **No small label above a heading** (eyebrow / kicker). One heading is enough. A
   label that names a value ("נפח" beside 4,200) is a label, not an eyebrow, and stays.
5. **No odd characters as decoration**: § ¶ ✦, arrows typed as text ("הכל ←"),
   ✓/✗ as text. Use an icon from `components/Icon.tsx` or nothing.
6. **Never invent a number.** Every figure comes from the user's data or from a
   source we can name. No data: say so or show nothing. Estimates stay marked "≈".

## Look

7. **No glow, almost no gradients.** At most one gradient per screen, and only if
   the screen is worse without it. No coloured shadows.
8. **No coloured stripe on the side of a card or row.** Say it with the text, an
   icon, or the value's own colour.
9. **An emoji is not an icon.** Draw it in `components/Icon.tsx`, in the same
   stroke style. No emoji in titles, toasts or buttons either.
10. **A coloured badge marks the exception only.** Mark the late dose, not the ones
    on time. If most rows carry a badge, remove it from all of the normal ones.
11. **A live dot only for something happening right now**, such as a running timer.
    Never for "saved", never pulsing for decoration.
12. **2–3 font sizes per screen.** Make hierarchy with weight, colour and space.
    Count them; a fourth needs a reason (the one number a tired user reads at
    arm's length is a good one).
13. **Scrolling must be visible.** Style the scrollbar to match the app, or let the
    next item peek in at the edge. Never hide the bar and leave no other hint.

## Behaviour

14. **No modal from a modal.** One sheet at a time, everything in it. A second step
    replaces the sheet's content. A destructive confirm happens in place (the button
    turns into "למחוק? / ביטול") or offers undo. Closing sheet A and opening sheet B
    in one tap is allowed, but first ask whether B belongs inside A.
15. **The whole row is the tap target**, not a "הצג" at its end. One row, one main
    action; a separate control in the row needs its own clear 44 px.
16. **Nothing moves after load.** Reserve the space of whatever is still loading:
    images get a size, late sections get their height.
17. **One skeleton, shaped like the final screen.** Not "טוען…" → spinner → content.
    Local data usually arrives in a few ms: then hold the space and show nothing.

## Process

18. **Look first.** Before designing a screen, see how two or three successful apps
    solved it (Strong, Hevy, Apple Fitness, MacroFactor, Apple Health…). Name them
    and what you took, in the PR or the reply. Don't claim to have looked if you haven't.
19. **Reuse.** Check `src/components/` and `src/index.css` before writing a control.
    One switch, one row, one segmented control, one empty state for the whole app.
20. **Fresh eyes, then delete.** After building, a new session or subagent that did
    **not** build the screen reviews it from screenshots and lists what can go. Then
    delete it.

## Building a screen

1. Do 18 and 19, then write the screen's one job in a sentence.
2. Build it. Remove whatever does not serve that sentence.
3. Run the greps below on the files you touched.
4. Screenshot every state you changed on an iPhone viewport (`devices['iPhone 13']`,
   Hebrew, real-looking data, not an empty database): the screen, open sheets, empty,
   loading, error.
5. Rule 20: give the reviewer the screenshots, this file, and the screen's one-sentence
   job. Not your reasoning, and not what you think is wrong.
6. Delete what the review found, re-shoot, then run the usual verification ritual.
   Skipping a finding is fine if you say why.

## Measuring (work in a loop)

Set numeric targets first, then change, measure, get a fresh-eyes review, fix, and repeat
until the targets hold. Report before and after numbers to Alon.

```bash
npm run dev &
CHROMIUM=/opt/pw-browsers/chromium node .claude/skills/clean-ui/measure.cjs <backup.json> out.json --shots=dir
```

It prints words, controls, font sizes, stripes, glow, gradients, labels above headings,
symbols, badges, cut-off text and Latin units per screen. Standing targets: 3 font sizes
(a 4th only for text inputs, 16 px, or the rest timer), and 0 stripes, glow, labels above
headings, symbols and Latin units. The backup is personal data: never commit it.

## Auditing

Check every rule from both sides, because each one misses things: **screenshots** for
1–4, 10, 12, 15 and overall noise, **code** for 5, 7–9, 11, 13, 14, 16, 17, 19. For each
finding give the screen, the rule number, what is there now, and what to delete or
change. Order by how often the user meets it. An audit ends in proposals: change
screens only once Alon has approved the list.

```bash
# Starting points. A hit is a question, not a verdict.
grep -rnP "[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}\x{2B00}-\x{2BFF}]|[←→§¶]" src --include=*.tsx  # 5, 9
grep -rnE "eyebrow" src --include=*.tsx                                                          # 4
grep -rnE "gradient|glow|accent-lift|animate-" src --include=*.tsx --include=*.css               # 7, 11
grep -rnE "w-\[3px\]|border-[se]-[24]" src --include=*.tsx                                       # 8
grep -rnE "className=.*chip" src --include=*.tsx                                                 # 10
grep -rohE "text-(2xs|xs|sm|base|lg|xl|[2-9]xl|\[[0-9.]+(px|rem)\])" <file> | sort | uniq -c      # 12
grep -rnE "no-scrollbar" src                                                                     # 13
grep -rnE "<Modal|confirmDialog\(" src --include=*.tsx                                           # 14
grep -rnE "טוען|return null" src --include=*.tsx                                                 # 16, 17
```

## Settled exceptions (Alon decided; don't re-flag)

- The RPE question pops up after the last set of an exercise, as a small centred card.
