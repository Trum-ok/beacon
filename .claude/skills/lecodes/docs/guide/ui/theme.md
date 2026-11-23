<!-- https://le.codes/docs/guide/ui/theme.md -->
# Theme & tokens

Step 3 of the UI track. In the program from the [previous step](https://le.codes/docs/guide/ui/state.md) the colors live in four constants at the top of the file — better than hex all over the code, but a constant can't change while the app is running. Today the palette moves into `theme()`, we get a dark/light switch for free, drop `color: "white"` from every `UIText`, and set up shared typography styles.

## Tokens instead of constants

`theme(values)` puts variables into one app-wide table and returns **accessors** — an object with the same keys whose values are strings like `"var(--card)"`. Such a string can go into any UI style, and the host resolves it at apply time. Numbers are lengths in logical px, strings pass through as-is.

A few keys are **roles** — the SDK itself reads them: `text` and `fontFamily` are the default color and font of every `UIText` that names none of its own, `bg` is the background of every screen (a screen's own `bgColor` wins), and `surface` / `border` / `textMuted` / `accent` color the tab bar you'll meet in the navigation step. Any other key — `card` and `muted` here — is the app's own and sits in the same call. So one `text` in the palette replaces `color: "white"` on every element:

```ts
const colors = theme({
  bg: "#0e0e12", card: "#1a1a20", muted: "#8a8a93", accent: "#FF4032",
  text: "#ffffff",   // a role: the color of every UIText without its own
})

const Stat = (value: string, label: string) =>
  UIColumn(
    UIText(value).style({ fontSize: 22, fontWeight: 800 }),
    UIText(label).style({ color: colors.muted, fontSize: 13 }),
  ).style({ bgColor: colors.card, borderRadius: 14, p: 12, gap: 2, flex: 1, alignItems: "center" })

const screen = UIScreen(
  UIText("Today").style({ fontSize: 32, fontWeight: 800 }),
  UIText(date().format("dddd, DD MMMM")).style({ color: colors.muted, fontSize: 15 }),

  UIRow(Stat("3", "done"), Stat("2", "left"), Stat("60%", "today")).style({ gap: 10, mt: 8 }),

  UIButton(UIText("+ New habit").style({ fontSize: 16, fontWeight: 700 }))
    .style({ bgColor: colors.accent, borderRadius: 16, p: 16, mt: 16, $pressed: { opacity: 0.8 } }),
).style({ bgColor: colors.bg, p: 20, pt: "comfort-top", gap: 4 })

screen.open()
```

The same pixels as before — but not one hex literal below the first four lines. What to know about the table:

- `theme()` **merges**: keys not mentioned in a call keep their values. That's why the palette and the font (below) can be set in separate calls.
- `colors.card` is literally the string `"var(--card)"`. It works **only in UI styles**: engine colors (`Sprite.color`, materials), SVG markup and native-view params receive the literal `var(--card)` and can't parse it. Keep a raw hex palette next to the accessors for those.
- A `var()` can carry a fallback — `"var(--accent, #FF4032)"` — used while the key is unset.
- Variables are for what should **change at runtime**. Spacing and font sizes stay plain TypeScript constants.

## Dark and light

Since every `var()` re-resolves at apply time, calling `theme()` again restyles **whatever is on screen right now, in place** — no tree rebuild, no prop threading, no call site that can be forgotten. Dark mode is a second call with a different palette:

```ts
const dark = { bg: "#0e0e12", card: "#1a1a20", text: "#ffffff", muted: "#8a8a93", accent: "#FF4032" }
const light = { bg: "#f2f2f7", card: "#ffffff", text: "#111114", muted: "#6b6b76", accent: "#FF4032" }

const colors = theme(dark)
const isDark = signal(true).stored("isDark")            // the choice survives a restart
effect(() => { theme(isDark.value ? dark : light) })    // now and on every change: the palette, `text` included

const ThemeToggle = () =>
  UIButton(UIText(() => (isDark.value ? "Light" : "Dark")).style({ color: colors.muted, fontSize: 13, fontWeight: 600 }))
    .style({ height: 32, px: 14, borderRadius: 16, bgColor: colors.card, $pressed: { opacity: 0.7 } })
    .onClick(() => { isDark.value = !isDark.value })

const Habit = (title: string, time: string, color: string) =>
  UIRow(
    UIColumn().style({ width: 10, height: 10, borderRadius: 5, bgColor: color }),
    UIText(title).style({ fontSize: 16, fontWeight: 600, flexGrow: 1 }),
    UIText(time).style({ color: colors.muted, fontSize: 13 }),
  ).style({ bgColor: colors.card, borderRadius: 16, p: 14, gap: 12, alignItems: "center" })

const screen = UIScreen(
  UIRow(
    UIText("Today").style({ fontSize: 32, fontWeight: 800, flexGrow: 1 }),
    ThemeToggle(),
  ).style({ alignItems: "center" }),
  UIText(date().format("dddd, DD MMMM")).style({ color: colors.muted, fontSize: 15 }),

  UIColumn(
    Habit("Morning run", "07:30", "#34c759"),
    Habit("Read 20 pages", "13:00", "#ff9f0a"),
    Habit("Stretching", "20:30", "#af6bff"),
  ).style({ gap: 10, mt: 16 }),
).style({ bgColor: colors.bg, p: 20, pt: "comfort-top", gap: 4 })

screen.open()
```

Tap the chip — the background, the cards, the captions and even the unstyled text repaint in one call. `isDark` holds the choice: the chip's label reads it, and the `effect` writes the matching palette into the table. Nothing on screen is bound to `isDark` — the repaint itself is the table's job, not reactivity's.

- Order doesn't matter: `theme()` before the screen is built or after — same result, the write lands immediately.
- A server-driven brand accent or a per-user color works the same way: derive a couple of variables from one hex, write them into the theme, everything repaints — mounted screens included.
- The habit colors (`#34c759` and friends) stayed literals on purpose: they're data, not styling — they shouldn't change with the theme.

:::note
`.stored("isDark")` is what remembers the choice across launches: every write is saved under that key, and the next launch starts from it — switch to light, restart the app, it comes back light. It's JSON in [localStorage](https://le.codes/docs/api/runtime/storage.md); more in the Data & networking step (being written).
:::

## Font and typography

An app-wide font is the `fontFamily` role. `font()` is a **compile-time macro**: it takes a family from the registry (~26 OFL fonts with Cyrillic) or your own `.ttf` from the project, registers the needed faces and returns the family name. Nothing to await or load by hand:

```ts
theme({ fontFamily: font("manrope", { weights: [400, 600, 700, 800] }) })   // all app text — Manrope
UIText("Heading").style({ fontFamily: font("unbounded") })                  // per element — a display face
theme({ fontFamily: font("./fonts/Brand.ttf") })                            // your own file: name and weight read from it
```

The argument is a string literal; an unknown id is a compile error listing the valid ones. `font("manrope")` alone installs the family's standard faces, 400 / 500 / 700; `{ weights }` lists the ones your styles use — the scale below needs 600 and 800. On a phone a `fontWeight` with no installed face is drawn in the system font. Three system families (`"serif"`, `"sans-serif"`, `"monospaced"`) work without `font()`. Details and the registry list: the [Fonts](https://le.codes/docs/api/ui/fonts.md) reference.

Sizes and weights, unlike colors, don't need to change at runtime — they're **plain style objects**. Type them with the global `Style<T>` helper and spread them into `.style({ ...type.h1 })`:

```ts
const colors = theme({ bg: "#0e0e12", card: "#1a1a20", text: "#ffffff", muted: "#8a8a93", accent: "#FF4032" })

const type = {
  h1:    { fontSize: 32, fontWeight: 800 } as Style<UIText>,
  h2:    { fontSize: 22, fontWeight: 800 } as Style<UIText>,
  body:  { fontSize: 16, fontWeight: 600 } as Style<UIText>,
  small: { fontSize: 13, color: colors.muted } as Style<UIText>,
}
const card: Style<UIColumn> = { bgColor: colors.card, borderRadius: 16, p: 14 }

const screen = UIScreen(
  UIText("Today").style(type.h1),
  UIText(date().format("dddd, DD MMMM")).style({ ...type.small, fontSize: 15 }),

  UIColumn(
    UIText("Read 20 pages").style(type.body),
    UIText("13:00 · 12-day streak").style(type.small),
  ).style({ ...card, gap: 4, mt: 16 }),
  UIColumn(
    UIText("60%").style(type.h2),
    UIText("done today").style(type.small),
  ).style({ ...card, gap: 2, alignItems: "center", mt: 10 }),
).style({ bgColor: colors.bg, p: 20, pt: "comfort-top", gap: 4 })

screen.open()
```

`Style<UIText>` is a type only — nothing to import or instantiate; it gives you property completion in the editor and catches typos. The spread `{ ...type.small, fontSize: 15 }` is ordinary TypeScript: the later key wins. Notice that `type.small` carries `color: colors.muted` — a style can reference a theme variable and then repaints with it.

## The tokens module

In a real project all of this lives in one file every screen imports — the standard shape of a le.codes app:

```ts
// theme.ts
const dark = { bg: "#0e0e12", card: "#1a1a20", text: "#ffffff", muted: "#8a8a93", accent: "#FF4032" }
const light = { bg: "#f2f2f7", card: "#ffffff", text: "#111114", muted: "#6b6b76", accent: "#FF4032" }

export const palette = dark                                    // raw hex — for anything that isn't a UI style
export const colors = theme(dark)
theme({ fontFamily: font("manrope", { weights: [400, 600, 700, 800] }) })

export const isDark = signal(true).stored("isDark")
effect(() => { theme(isDark.value ? dark : light) })

export const type = {
  h1: { fontSize: 32, fontWeight: 800 } as Style<UIText>,
  body: { fontSize: 16, fontWeight: 600 } as Style<UIText>,
  small: { fontSize: 13, color: colors.muted } as Style<UIText>,
}
```

```ts
// screens/today.ts
import { colors, type } from "../theme"

export const todayScreen = UIScreen(
  UIText("Today").style(type.h1),
).style({ bgColor: colors.bg, p: 20, pt: "comfort-top" })
```

A settings screen imports `isDark` and flips it — every open screen repaints.

## The whole screen

The tracker from the previous step on tokens: palette and theme switch at the top, typography as shared objects, not a single `color: "white"`. The list, the stats and the button work as before:

```ts
const dark = { bg: "#0e0e12", card: "#1a1a20", text: "#ffffff", muted: "#8a8a93", accent: "#FF4032" }
const light = { bg: "#f2f2f7", card: "#ffffff", text: "#111114", muted: "#6b6b76", accent: "#FF4032" }
const colors = theme(dark)
const isDark = signal(true).stored("isDark")
effect(() => { theme(isDark.value ? dark : light) })

const type = {
  h1: { fontSize: 32, fontWeight: 800 } as Style<UIText>,
  h2: { fontSize: 22, fontWeight: 800 } as Style<UIText>,
  body: { fontSize: 16, fontWeight: 600 } as Style<UIText>,
  small: { fontSize: 13, color: colors.muted } as Style<UIText>,
}

type Habit = { id: number; title: string; time: string; color: string; done: boolean }
const habits = signal<Habit[]>([
  { id: 1, title: "Morning run", time: "07:30", color: "#34c759", done: true },
  { id: 2, title: "Read 20 pages", time: "13:00", color: "#ff9f0a", done: true },
  { id: 3, title: "Practice piano", time: "18:00", color: "#5e9eff", done: false },
  { id: 4, title: "Stretching", time: "20:30", color: "#af6bff", done: false },
])
const doneCount = computed(() => habits.value.filter((h) => h.done).length)
const toggle = (h: Habit) => {
  habits.value = habits.value.map((x) => (x === h ? { ...x, done: !x.done } : x))
}
const IDEAS = ["Glass of water", "10 minutes of meditation", "A walk", "No phone before bed"]
const addHabit = () => {
  const n = habits.value.length
  habits.value = [...habits.value, { id: n + 1, title: IDEAS[n % IDEAS.length], time: "21:00", color: dark.accent, done: false }]
}

const Chip = (label: () => string, onTap: () => void) =>
  UIButton(UIText(label).style({ ...type.small, fontWeight: 600 }))
    .style({ height: 32, px: 14, borderRadius: 16, bgColor: colors.card, $pressed: { opacity: 0.7 } })
    .onClick(onTap)

const Stat = (value: () => string, label: string) =>
  UIColumn(UIText(value).style(type.h2), UIText(label).style(type.small))
    .style({ bgColor: colors.card, borderRadius: 14, p: 12, gap: 2, flex: 1, alignItems: "center" })

const HabitRow = (h: Habit) =>
  UIButton(
    UIColumn(UIText(h.done ? "✓" : "").style({ fontSize: 15, fontWeight: 700, color: "#ffffff" })).style({
      width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center",
      bgColor: h.done ? h.color : "transparent", border: h.done ? "0" : `2px solid ${h.color}`,
    }),
    UIColumn(UIText(h.title).style(type.body), UIText(h.time).style(type.small)).style({ gap: 2, flexGrow: 1 }),
  )
    .style({ bgColor: colors.card, borderRadius: 16, p: 14, gap: 12, opacity: h.done ? 0.75 : 1, $pressed: { opacity: 0.6 } })
    .onClick(() => toggle(h))

const screen = UIScreen(
  UIRow(
    UIText("Today").style({ ...type.h1, flexGrow: 1 }),
    Chip(() => (isDark.value ? "Light" : "Dark"), () => { isDark.value = !isDark.value }),
  ).style({ alignItems: "center" }),
  UIText(date().format("dddd, DD MMMM")).style({ ...type.small, fontSize: 15 }),

  UIRow(
    Stat(() => `${doneCount.value}`, "done"),
    Stat(() => `${habits.value.length - doneCount.value}`, "left"),
    Stat(() => `${Math.round((doneCount.value / habits.value.length) * 100)}%`, "today"),
  ).style({ gap: 10, mt: 8 }),

  UIColumn(() => habits.value.map(HabitRow)).style({ gap: 10, mt: 12 }),
  UISpacer(),

  UIButton(UIText("+ New habit").style({ ...type.body, fontWeight: 700, color: "#ffffff" }))
    .style({ bgColor: colors.accent, borderRadius: 16, p: 16, $pressed: { opacity: 0.8 } })
    .onClick(addHabit),
).style({ bgColor: colors.bg, p: 20, pt: "comfort-top", pb: "comfort-bottom", gap: 4 })

screen.open()
```

Note the two places where a color is set explicitly, and rightly so: the check mark inside the colored circle and the label on the accent button — they sit on a colored surface and must stay white in both themes. Everything else follows the table.

## What you learned

- `theme(values)` is the app's one variable table; it returns accessors like `"var(--key)"` that plug into any UI style.
- The SDK reads the role keys: `text` / `fontFamily` set the default text (no more `color: "white"` on every element), `bg` every screen's background, `surface` / `border` / `textMuted` / `accent` the tab bar.
- Calling `theme()` again restyles open screens in place: dark mode, a brand, a per-user accent — one call. A `.stored()` signal and an `effect` remember the user's choice.
- `font("id")` is a compile macro: using a font declares it. Nothing to wait for; `{ weights }` installs the faces your styles use.
- Sizes and weights are plain `Style<T>` objects spread into `.style()`; in a project all of this lives in a `theme.ts` module.

Reference: [Theme](https://le.codes/docs/api/ui/theme.md) · [Styling](https://le.codes/docs/api/ui/styling.md) · [Fonts](https://le.codes/docs/api/ui/fonts.md) · [Element model](https://le.codes/docs/api/ui/overview.md).

**Next:** [lists & data](https://le.codes/docs/guide/ui/lists.md) — scrolling that doesn't stutter: `UIScrollable` for the screen body and `UIVirtualizedList` for a long history.
