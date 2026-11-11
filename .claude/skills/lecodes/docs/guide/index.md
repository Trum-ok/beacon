<!-- https://le.codes/docs/guide/index.md -->
# Guide

Learn le.codes by building. The guide starts with a ten-minute introduction — how the platform works and what makes a project different from a regular TypeScript codebase — then splits into **tracks**: pick the kind of app you want to build and follow its steps in order. Every step grows the same project and ends in a working state you can run right away.

## Start here

Three short pages everyone should read, whatever you're going to build:

1. **[Installation](https://le.codes/docs/guide/install.md)** — what to install and what not to: you start in the browser with no install at all, and the mobile app, Desktop and the CLI join in when you need them.
2. **[Your first run](https://le.codes/docs/guide/first-run.md)** — create a project, see it running in the editor, open it on your phone.
3. **[Anatomy of a project](https://le.codes/docs/guide/project-anatomy.md)** — the handful of rules that make a le.codes project different from ordinary TypeScript: globals instead of imports, the entry point, assets, the frame loop.

## Pick your track

Three tracks, one per kind of app. They are independent — start with the one that matches what you want to make, come back for the others later.

**UI app.** Screens and styles, interaction and state, an app-wide theme, lists that don't lag, navigation, forms, overlays — finished with native-feel polish. You'll build a real multi-screen application — the track for tools, clients, and anything interface-first.

**3D scene.** Meshes, materials, lighting, GLB models, camera control, picking, physics — and at the end, the same scene placed on your table in AR.

**2D game.** Sprites, the game loop, touch input, sprite animation, tilemaps, physics. You'll build a small game, one mechanic at a time.

:::note
The [UI track](https://le.codes/docs/guide/ui/first-screen.md) is complete — eight steps from the first screen to polish. The 3D and 2D tracks are being written — their steps light up in the sidebar as they land. "Start here", the [CLI](https://le.codes/docs/guide/cli.md) and [le.codes Design](https://le.codes/docs/guide/design.md) pages are ready too, and the [API Reference](https://le.codes/docs/api/index.md) already covers the whole SDK.
:::

## Going further

After a track: cross-cutting topics that apply to every kind of app — working with data and the network, drawing charts and custom graphics with `Canvas`, [publishing by link, QR code and in le.store](https://le.codes/docs/guide/publish.md), [shipping to the App Store and Google Play](https://le.codes/docs/guide/store-release.md), [developing locally](https://le.codes/docs/guide/cli.md) with the `lecodes` CLI, designing screens in [le.codes Design](https://le.codes/docs/guide/design.md), extending the runtime with plugins.

## Guide vs API Reference

The two sections complement each other. The **guide** teaches by building — it shows the shortest good path and links out as it goes. The **[API Reference](https://le.codes/docs/api/index.md)** documents every global precisely: signatures, units, edge cases. When a guide page mentions `UIScreen` or `setLoop`, the reference is where the full contract lives.
