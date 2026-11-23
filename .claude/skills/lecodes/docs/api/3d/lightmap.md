<!-- https://le.codes/docs/api/3d/lightmap.md -->
# Lightmap

Baked lighting for geometry that never moves: `lecodes lightmap bake` traces the sun, the sky, the
lamps and their bounces onto every static surface once, at development time; at runtime the statics
take their light from those atlases, at no cost per frame and with shadows sharp at any distance.
Light and shadows computed every frame are [Light](https://le.codes/docs/api/3d/light.md); a baked level's vegetation is
[foliage](https://le.codes/docs/api/3d/foliage.md). A worked example from an empty project: [Bake a level's lighting](https://le.codes/docs/api/cookbook/bake-a-level.md).

- bake the lighting of a static level
- add lightmap UVs to GLB models before a bake
- load a bake in a scene file or in a hand-built scene
- choose which objects are baked and which stay real-time
- light moving characters and props in a baked level
- make glowing surfaces (panels, screens, signs) light the level, or keep them decoration
- make baked lighting cheaper on a weak or integrated GPU
- debug a bake: show the light alone, find the texel under the cursor
- tune bake quality, atlas size and texel density

**Platforms:** desktop. Not on iOS (a real bake's BC6H light pages abort the app at
`Lightmap.load`); Android and the web player only on a GPU / browser with BC6H (BPTC) textures —
most phones lack them, and the app then aborts the same way; on the web (Web Lite) and in headless
tests `Lightmap.load` resolves `null` and the level renders unbaked. The bake itself runs only in
`lecodes-bake`, the bake tool (Windows / Linux), on a GPU with hardware ray tracing: OptiX on an
NVIDIA card, Vulkan ray query on any other (Radeon RX 6000+, Arc) — `--tracer` picks, the driver
alone is needed.

## Bake the lighting of a scene file's level: `env: { lightmap: bake(…) }`

Baking the lighting of a level that is a [scene file](https://le.codes/docs/api/3d/scene-files.md) takes one line and no code:

```ts
export default defineScene({
  env: {
    skybox: { texture: asset('../assets/sky.ktx') },
    lightmap: bake('../assets/lightmap/level.bake'),
  },
  nodes: {
    ground: { mesh: { kind: 'plane', normal: [0, 1, 0] }, scale: 40 },
    barrel: { model: asset('../assets/props/barrel.glb'), aspects: [use(Shape), use(Physics)] },
    lamp: { light: { kind: 'point', intensity: 1500, range: 10 }, position: [0, 3, 0] },
  },
})
```

`bake(path, options?)` names the level's bake: the `.bake` file `lecodes lightmap bake` writes and
reads back. The `.bake` is a MANIFEST — it names every file the bake wrote next to it: the atlas
pages, the aux pages, the reflection probes, the light grid, the packed lightmap uvs. `bake()` is a
compile-time macro (like `asset()`): the compiler reads the manifest and puts every file it names
into the bundle, so the scene lists no page, and a rebake that takes another page count needs no
edit. The path is a string literal relative to the file that calls it (`./`, `../`), else to the
project root. The second argument is the level's options (below), an object literal.

**The first bake works on a scene that references a bake that does not exist yet.** Before it,
there is no manifest: the level compiles and runs unbaked, `Lightmap.load` warns
`Lightmap: no bake at assets/lightmap/level.bake yet — run lecodes lightmap bake`, and the path is
where `lecodes lightmap bake` writes. A file the manifest names that is missing from the project
fails the compile, naming it — rebake.

With `env.lightmap` set, the statics are **derived, not declared**: every `model` / `mesh` node
is a lightmap static — a receiver and an occluder in the bake, no real-time shadow casting once
the bake applies — unless something moves it: a `Physics` aspect (`dynamic`, Physics' default, or
`kinematic`) or a `CharacterController`. Children of a mover are movers too. A physics-less
decoration is static; the barrel above keeps its real-time shadow. `lightmap: true | false` on a
node overrides the rule for the exceptions (a code-animated prop without physics → `false`, a
kinematic platform that never actually moves → `true`); prefab subtrees inherit the wrapper's
verdict; `make()` subtrees are code and register themselves with `Lightmap.add`. `lightmap: 'cube'`
is a static whose meshes bake as AMBIENT CUBES instead of atlas texels — still an occluder, its own
light baked where it stands, the way the bake treats small and thin props by itself — for a pipe run,
a fence or a prop whose lightmap seams show; the `cube` option (and the bake's `--cube`) does the
same by name, regular expressions over the bake's keys (`bake('…', { cube: ['SM_pipe', 'SM_fence'] })`).
A static `terrain:` node is built with the baked terrain material and bakes as one rect. Keys in the
bake are node paths (`perimeter/metalfence1`), so a rename or a move means a rebake. A
`light: { kind: 'point' }` node is a lamp of the bake ([light.md](https://le.codes/docs/api/3d/light.md): `baked`, `bakeArea`).
The bake applies when `load()` has built every node — and that is exactly where
`lecodes lightmap bake` runs it. The scene editor renders real-time shadows (edit mode ignores the
bake) and shows the verdict as a "Baked lighting" switch on model/mesh nodes.

### The level's options: `bake()`'s second argument

```ts
bake('./assets/lightmap/level.bake', {
  lightScale?: number                          // DEBUG multiplier on the atlas' lux (default 1)
  emissiveNits?: number                        // FOR THE BAKE: cd/m² of emission 1.0 (--emissive-nits wins)
  emissiveBake?: boolean                       // false = emissive surfaces light nothing (default true)
  transmit?: Record<string, number | { through?, diffuse? }>   // FOR THE BAKE: materials light passes through
  cube?: string[]                              // FOR THE BAKE: keys (regex) baked as ambient cubes; --cube adds its own
})
```

`emissiveNits` is the radiance of emission 1.0 on this level and `emissiveBake: false` keeps every
glowing surface out of the bake — both [below](#emission). `transmit` lets light through materials
by glTF name (`"name*"` = every name with that start): a number is the share that passes straight
(an awning's patterned light on the sand), `{ through, diffuse }` adds the share the fibres scatter.

## Emission: three forms, one switch {#emission}

A glowing surface — a ceiling panel, a screen, a sign — lights the level in the bake: every lit
region of it becomes a RECTANGLE LAMP (the bake does not hunt for small bright surfaces with its
rays; it lights from them like from a `bakeArea` lamp — soft shadows, into the atlas, the light
grid and the probes alike). The glow is declared in one of three equivalent forms, and each carries
its own switch:

| form | the glow | its switch |
|---|---|---|
| code | `Material.lit({ emissive: '#ffe9c8', emissiveNits: 1600 })` on a static `Mesh` | `emissiveBake: false` among the options |
| scene file | the same keys: `material: { lit: { emissive: '#ffe9c8', emissiveNits: 1600 } }` | `emissiveBake: false` in the same `lit` |
| GLB | the glTF material's emissive factor × `KHR_materials_emissive_strength` × its map | the material's extras `{"lecodes":{"emissiveBake":false}}` — the Unity importer writes it from the material's "Global Illumination" flag |

```ts
// in a scene file's nodes: a panel that lights the room, and a sign that only glows
lamp: {
  mesh: { kind: 'plane', normal: [0, -1, 0] }, scale: [1.2, 1, 0.6], position: [0, 3.8, 0],
  material: { lit: { color: '#222', emissive: '#ffe9c8', emissiveNits: 1600 } },
},
sign: {
  mesh: { kind: 'plane' }, position: [3, 2, -9.8],
  material: { lit: { emissive: '#ff3355', emissiveNits: 200, emissiveBake: false } },
},
```

**How bright.** A `lit` glow with `emissiveNits` emits exactly those nits. Everything else — a
GLB's emission, a `lit` glow without nits — is emission × the LEVEL's `emissiveNits` (the `bake()`
option, or `--emissive-nits`; default what the camera makes of 1.0, `1.2 × 2^EV100`). An imported
pack's emission is a look tuned for the eye, not a light: the level says what its panels really give
(a 1.3 m ceiling panel of ~8000 lm is ~1600 nits). `emissiveNits: 0` on the level = nothing emits.

**The override.** The level-wide `bake('…', { emissiveBake: false })` vetoes all three forms: every
glowing surface is decoration, the level is lit by its lamps (a `kind: 'point'` light with a
`bakeArea` next to every panel — the Unity packs' way), and `emissiveNits` only says how bright the
glow is DRAWN (scene-referred: nits through the camera's exposure).

The bake's log counts what it found, next to the lamps:

```
1 emitter material(s), 0 vetoed (emissiveBake: false) - emitting: glow
emissive surfaces: 1 lit region(s) on 1 instance(s) became rectangle lamps: 0.7 m2 emitting, 3029 lm in all (3029 lm a region), emission 1.0 = 38400 nits; …
3 lamp(s) baked (64 shadow rays each): 1 point, 2 rectangle(s), 3515 lm a rectangle on average
```

A GLB material is named by its glTF name, a Mesh by its key; `vetoed: …` lists the ones their own
switch keeps out, and a level-wide veto ends the line with `the level's emissiveBake: false: none of
them lights the level`. `--logs` adds the SDK's `emission 1.0 = … nits` line saying where the
level's number came from. The glow on screen is unchanged by any switch: a vetoed surface still
draws it.

## Bake a level step by step: lightmap UVs, `lecodes lightmap bake`

1. **Lightmap UVs come with the bake.** `lecodes lightmap bake` unwraps every static that has no
   `TEXCOORD_1` itself: the unwrap cuts its meshes into charts, which go into the bake's `<stem>-uv1.bin`
   — no GLB of the project is written, so a raw import bakes as it is. A file that carries
   `TEXCOORD_1` keeps it, and vegetation (`foliage: true`) is never unwrapped: it reads the ground's
   light. `lecodes assets unwrap <glb | dir …>` writes the charts into the file itself (`--force`
   unwraps a file again; skinned meshes are left alone — a rigged character never stays in one pose),
   and is the way to bake a level in ONE GLB coarser where nobody walks:
   `--zone "x0,y0,z0,x1,y1,z1[;…]"` (with `--groups`) names where the player walks, as boxes in world
   metres, and the meshes far from those boxes get a coarser texel — x2 past `--zone-near` (12 m),
   x4 past twice that, and so on up to `--zone-max` (x4). Run it
   before the bake; the bake then leaves the file as it is. The unwrap only CUTS charts: the bake packs
   them itself, per mesh, and hands the runtime the packed set through `<stem>-uv1.bin` (named in the
   manifest), so a mesh's atlas rect is its own whatever file it came from, and a level in one GLB
   spans pages.
2. **Mark the level** — `env: { lightmap: bake('./assets/lightmap/level.bake') }` in the scene file
   (above), or `Lightmap.add` + `Model.load { lightmap: true }` + `Lightmap.load(scene, bake(…))` in
   code (below).
3. **Bake**: `lecodes lightmap bake` — no flags needed. The compile finds the `bake()` the entry
   reaches (`--entry main.ts` by default) and the files land next to the `.bake` it names. The app
   runs in `lecodes-bake`, the bake tool (the windowless host with the bake built in); when the
   level finishes loading, the bake tool traces the scene on the GPU and writes, for
   `assets/lightmap/level.bake`: `level.bake` (the manifest, JSON), `level-light.ktx2` (irradiance in
   lux, BC6H), `level-aux.ktx2` (sky visibility, the directional share and direction of the light),
   `level-probes.ktx2` (reflection probes), `level.lgrid` (the light grid for movers) and
   `level-uv1.bin` (the packed lightmap uvs); a bake that takes more than one atlas page writes
   `-light_1.ktx2`, `-aux_1.ktx2`, …, and `--split` adds `-direct[_n].ktx2` / `-indirect[_n].ktx2`.
   The host writes the KTX2 files itself: no KTX-Software needed. Nothing is pasted into the scene:
   the next compile reads the manifest. An entry that reaches several `bake()` calls (a game whose
   menu opens any level) bakes one per run: `--name <stem>` picks it. `--out <dir>` writes the
   files elsewhere — a second seed for `lecodes lightmap diff` — and leaves the level's bake as it
   was. The bake needs `lecodes-bake` — the CLI downloads it on first use; `LECODES_BAKE_EXE`
   points at a local build (hosts/desktop `build.ps1 -Bake`) — and a card with hardware ray
   tracing; `--denoiser` picks the AI denoiser (OptiX's on NVIDIA, Intel Open Image Denoise
   elsewhere: its libraries ship beside `lecodes-bake`). The bake tool has no physics, 2D, audio,
   net or navmesh: a level's `Physics` aspects do nothing there (the statics are what
   `Lightmap.add` registers). A hand-built app skips its menus while `Lightmap.baking` is true — a
   title screen never reaches the scene.
4. Run the app: the bake applies, or quietly does nothing where the host has no lightmap support
   (the platform line above).

## Load a bake in a hand-built scene: `Lightmap.add` / `Lightmap.load`

```ts
const scene = new Scene()
scene.add(Light.sun())
scene.open()

const main = async () => {
  const crate = await Model.load(asset('./assets/props/crate.glb'), { lightmap: true })
  const ground = Mesh.plane({ material: Material.lit({ color: '#9a9488' }), normal: [0, 1, 0], scale: 40 })
  const holder = new Node()
  holder.add(crate)
  scene.add(holder, ground)
  Lightmap.add(holder)                 // static: a receiver AND an occluder
  Lightmap.add(ground)                 // Mesh.plane / Mesh.box work too
  // after the static scene is built: the bake fires here under `lecodes lightmap bake`
  const info = await Lightmap.load(scene, bake('./assets/lightmap/level.bake', { emissiveBake: false }))
  if (info) console.log(`baked: ${info.applied} of ${info.total} statics, ${info.pages} page(s)`)
}
main()
```

```ts
bake(path: `${string}.bake`, options?: LightmapOptions): LightmapDef   // compile-time: the manifest's files + options
Lightmap.add(node: Node, key?: string, { cube? }?): Node   // a Model, a Mesh, or any node holding them; cube = ambient cubes, no texels
Lightmap.track(node: Node, on = true)              // a MOVER spawned by code takes the light grid
Lightmap.load(scene, def: LightmapDef): Promise<LightmapInfo | null>
Lightmap.baking: boolean                           // true under `lecodes lightmap bake`
Lightmap.moverShadows: boolean                     // movers' sun shadows on the statics; default true
Lightmap.clear()                                   // forget every registration (scene rebuild)

LightmapDef = {                 // what bake() compiles to — written by the macro, never by hand
  data: string | null           // <stem>.bake — null until the first bake
  path: string                  // the .bake, project-relative (messages; the bake's target)
  light: string[]               // <stem>-light[_n].ktx2, every page in order
  aux: string[]                 // <stem>-aux[_n].ktx2, pages like `light`
  probes?: string               // <stem>-probes.ktx2 — absent: statics reflect the sky's SH alone
  volume?: string               // <stem>.lgrid — absent: movers keep the scene's IBL
  uv1?: string                  // <stem>-uv1.bin — the packed lightmap uvs the rects map
  direct?, indirect?            // DEBUG: the pages of a `--split` bake
  ...LightmapOptions            // bake()'s second argument, as written
}

LightmapInfo = { size, texel, pages, applied, total, missing: string[] }   // null = nothing applied
```

`env.lightmap` in a scene file is the same `bake()` call; the scene runtime passes it to
`Lightmap.load` once the level is built.

## Stable names for baked nodes — `key`

Each registered static needs a stable name in the bake: by default the node's `name` plus a running
number in registration order (`container#3`); pass `key` when names are not stable. A node holding
several models gets `key/0`, `key/1`, … `load` reports keys present on one side only — a layout
change means a rebake. Clones inherit `{ lightmap: true }`, so one `Model.load` + `clone()` per prop
type is enough. A node that holds no Model or Mesh is warned about and skipped.

## When `Lightmap.load` returns `null`

`load` resolves `null` — and the level renders unbaked — when there is no bake yet (`bake()` found no
manifest at compile time: `no bake at <path> yet`), the files cannot be read (a warning names them),
the bake is older than the runtime (`rebake`), the host has no lightmap support (warned once) or the
app runs under `lecodes lightmap bake`, where this call is what starts the bake.

## What is baked and what stays real-time

`light` = the texel's irradiance in lux — the sun, the sky, the lamps and their bounces (soft
penumbrae come from the sun's angular size and the lamps' radius, not a blur); `aux` = the sky
visibility, the directional share and the direction of the light. A static gets nothing from the
real-time sun or lamps (the engine keeps those off baked renderables through light channels);
movers, glass and anything loaded without `lightmap: true` stay real-time, and the real-time shadow
map holds only them — which makes their shadows crisper too. A lamp that must light statics live
too (`Light.point({ baked: false })`) is kept out of the bake and put on the statics' channel; a
baked lamp is held dark in real time while the light grid is loaded — see [Light](https://le.codes/docs/api/3d/light.md).

The light is baked — the sun's direction, colour and intensity, the sky, the lamps and the layout.
Change any of them → rebake. Exposure stays live.

## Light moving objects in a baked level: `Lightmap.track`

Characters, enemies and props that move are not baked: they take their ambient light from the
light grid (`volume`) at the place they are at, whatever their shader: a scene file marks every node a Physics aspect or a CharacterController moves, code
marks what it spawns with `Lightmap.track` (safe before the bake has loaded; `on = false` hands the
subtree back to the scene's IBL).

```ts
const scene = new Scene()
scene.add(Light.sun())
scene.open()

const main = async () => {
  const enemy = await Model.load(asset('./assets/enemy.glb'))   // no `lightmap: true`: it moves
  enemy.position = [3, 0, -2]
  scene.add(enemy)
  Lightmap.track(enemy)        // its ambient light comes from the bake's light grid where it stands
}
main()
```

**Movers' shadows on the statics.** A bake that wrote the sun map lets a mover darken the baked
ground under it (the lightmap shader reads the real-time shadow map there). `Lightmap.moverShadows
= false` turns that off, live — the cheapest lighting tier: a baked surface then takes no real-time
shadow at all, while a mover still shades itself and the other movers.

## Materials and meshes a bake accepts

Lightmapped GLB primitives run a lit PBR shader that reads the glTF base colour, metal-rough,
occlusion, emissive and normal maps on UV0 with their factors; alpha-MASK materials take its masked
twin. A material that needs more — a map on UV1, texture transforms, BLEND (glass),
`KHR_materials_unlit`, spec-gloss, clearcoat, sheen, transmission, volume, specular — is declined
with a `[lightmap] …` log line naming what it lacks, and renders with the standard shader, lit
real-time, unbaked — and it keeps casting a real-time shadow on top of the one the atlas holds.

`Mesh` receivers sample the atlas through `Geometry.uv1`: `Mesh.box` lays its six faces out in
proportion to their areas, `Mesh.cylinder` unwraps its side and caps, a plane's own `uv` already is
a chart; a custom `Geometry` can set `uv1` itself (absent = `uv`, so a UV-scaled or tiled mesh needs
one). A Mesh receiver's lit material becomes a lightmap material with the same colour, map,
roughness, metallic and glow when the bake applies.

The bake reads a Mesh's live `Material.lit`: its colour and metallic (the albedo of every bounce off
it), its glow and its switch ([above](#emission)), and its `map` when the texture came from
`Texture.load` — a PNG, JPEG or Basis KTX2, whose bytes the bake tool keeps and decodes like a GLB's
images. A map made from a Canvas or `Texture.fromPixels` is not read: the colour alone bakes, and
the log says `N Mesh map(s) could not be read`. A Mesh drawn with any other shader (`unlit`, a
custom `.mat`) bakes as a light grey surface, named in the log (`N Mesh(es) drawn with "unlit" bake
with the default grey material …`).

**LOD levels bake too.** A model's `_LOD<n>` meshes (`lecodes assets doctor --lod`, a Unity
import's LOD groups) get a record and a rect each, like the level-0 mesh they stand in for: the
bake shades their texels against the level-0 geometry (a level is never an occluder, never a second
lamp, never a second wall in front of the first), at a coarser texel (x4 per level, x16 at most: a
level shows only when the model is far), and a level whose base mesh bakes as ambient cubes takes
the base's cubes. So the LOD pass switches levels under a lightmap without a change of light, and no
level casts a real-time shadow. A level without `TEXCOORD_1` gets no record (the foliage packs' levels:
their shader reads the ground's light instead). Before 2026-11-02 the levels were left out and drew
unlit; rebake a level baked before that.

## Cheaper baked-light shader for a weak GPU: `Material.lightmapShading`

```ts
Material.lightmapShading = 'lite'    // 'full' (default) | 'lite' — before the level loads
```

The engine-wide choice of the lightmap shader. `'full'` is the target's own (on desktop: the
bicubic atlas fetch, eight probe corners, the sun's highlight on metal); `'lite'` is the shader the
phones ship (bilinear fetch, one probe corner, no sun highlight; the movers' shadows on the statics
stay) — some 30 % less per pixel on an integrated GPU, the picture a phone shows. It is read when a
lightmap material is first made, which `Model.load({ lightmap })` does once per world: set it at
boot, like `Texture.maxSize` — a later change takes the next level. A host without the lite
material (a phone: its own is that shader already) warns once and takes the full one.

## Debug a bake: data views, the texel under the cursor — `Lightmap.debug`

```ts
Lightmap.debug(mode: LightmapDebugMode | number, params?: { luxRange?: [lo, hi] })   // 'off' = back
Lightmap.debugModes: readonly LightmapDebugMode[]  // the names in order — for a knob that cycles them
Lightmap.probe(screenX, screenY): LightmapProbe | null   // the baked texel under a screen point (logical px)
Lightmap.debugProbes(on: boolean, radius = 0.2): number  // a mirror ball at every reflection probe
```

`debug` switches every lightmapped surface to a DATA view, level-wide: `irradiance` (the lighting
alone on a white material), `albedo`, `normal`, `shadingNormal`, `share`, `skyVis`, `atlas` (a
texel checker per instance), `direction`, `lux` (false colour over `luxRange`, log10, default
`[0, 5]`), `relief`, `probe`, `probeMap`, `skyPath`, `probePath`; `direct` / `indirect` bind the
pages of a `--split` bake (its manifest names them). `probe` answers `{ key, entity, node, material, page,
texel, uv1, world, distance }` — the texel to look up with `lecodes lightmap inspect`; null when
nothing baked is under the point. `debugProbes` returns how many balls it placed.

## Three ways a static takes its light: atlas texels, ambient cubes, the light grid

Every mesh of a static is one RECORD of the bake (`<node key>@<index>` in the `.bake`), and each
record is lit one of three ways:

- **Atlas texels** — the default: the mesh's charts get a rect of the atlas at the level's texel,
  the shader reads its light per pixel. Right for anything a shadow or a gradient can read on:
  walls, floors, furniture.
- **Ambient cubes** — no rect: the record stays an occluder (its shadow and bounce are baked onto
  its neighbours) and takes its own light from six sides measured where it stands, blended by the
  normal; a long one gets a cube per `--object-slab` metres along its length (default 1 m, 16 at
  most) blended along it. Smooth, seamless, cheaper per pixel than the atlas, but without the
  object's own shadow on itself. The bake chooses it by itself for the SMALL (`--min-texels 12`:
  under that many texels along every axis — cartridges, boxes, elbows) and the THIN
  (`--thin-texels 4`: no chart wider than that many texels across — pipes, rails, cables, blinds, gun
  barrels: a strip of 1–3 texels around a tube cannot hold the light's change around it and its uv
  seam shows as a step). Mark more by hand: `--cube <regex>` / the `cube` option of `bake()` over the
  record keys (`'SM_pipe'`, `'SM_fence'`, `'@1$'` for one mesh), or `lightmap: 'cube'` on a node.
  `--dry-run` lists what each rule took, kind by kind.
- **The light grid** — movers (`lightmap: false`, physics) read the bake's `.lgrid` at their position
  every frame (`Lightmap.track`); the real-time sun and lamps stay on them. Not for statics.

## Bake quality, atlas size and texel density: `lecodes lightmap bake` options

No flag names the target: the files go next to the `.bake` the level's `bake()` names ·
`--out <dir>` writes them elsewhere instead (a second seed for `lecodes lightmap diff`) ·
`--name <stem>` picks the level when the entry reaches several `bake()` calls · `--entry main.ts`
the file that opens the level · `--size 4096` atlas page edge · `--texel 0.05` metres per texel
and `--pages 4` pages to fill before the bake coarsens the texel (ask finer than you need with the
pages capped — `--texel 0.04 --pages 1` — and the bake settles on the finest texel that fits; the
log says `asked 4.00 cm texels, … fit 4.58 cm`) · `--detail-texels 2000` a surface under that many
texels is laid out finer, 3x at most · `--sun-rays 64` / `--sky-rays 2048` / `--light-rays 64` /
`--bounce-rays 128` / `--bounces 3` / `--patch-samples 64` quality · `--dark-boost 2` that many times
the bounce samples for the texels the bounce lights (below) · `--denoise no-sun` which layers
the AI denoiser filters (`none|indirect|no-sun|all`) and `--denoiser auto` which one (`optix` on an
NVIDIA card, `oidn` = Intel Open Image Denoise anywhere) · `--tracer auto` which GPU API traces
(`optix` on NVIDIA, `vulkan` ray query on any card with hardware ray tracing: Radeon RX 6000+, Arc,
RTX — the driver alone) · `--sun-angle 0.53` the sun's diameter in degrees (bigger = softer edges) ·
`--min-texels 12` / `--thin-texels 4` / `--object-slab 1` / `--cube <regex>` what bakes as ambient
cubes (above) · `--probe-spacing 4` reflection probes (0 = none) · `--volume 1` light grid cell in
metres (0 = none) · `--split` also writes the direct and the indirect light as page sets of their
own (the `direct` / `indirect` views) · `--dry-run` the atlas layout only (pages, texel, fill, what
leaves the atlas — seconds, nothing written) · `--frames 900` load headroom. The full list with every
flag's reasoning: `lecodes lightmap bake --help`; `lecodes lightmap stats | diff | inspect` read a
finished bake.

The bake runs only in `lecodes-bake` (it is a development tool; the desktop host the game ships on
carries no bake). A host without lightmap calls (the web, headless tests) warns once
(`Lightmap: this host has no lightmap support`) and draws the level unbaked.

## Recommendations for a final bake

Measured on Chernobyl in LightCheck (2026-11-18: 26 M texels on 3 pages at 12.23 cm, RTX 4070 Ti,
about 190 s with every default before the dark boost, about 235 s with it). "Error" below is the
final light of the bounce-lit texels of one dark flat against a bake with 2048 bounce paths and
1024 patch samples (762 s).

- **Bake with the defaults.** They are the recommended quality now: `lecodes lightmap bake` plus the
  flags the level already needs (`--probe-indoor`, `--entry`).
- **Dark interiors: `--dark-boost`, not `--bounce-rays`.** A room lit only by light bounced in from
  another room is where the bounce's noise shows as blotches after the denoiser. `--dark-boost <k>`
  re-traces only those texels (17 % of Chernobyl) so they get k times the bounce samples. That
  second pass is guided: each 8x8-texel block measures which bright surfaces its
  own texels see and aims the samples there, so the default of 2 reads about as clean as 8 did
  without it (a block of flats' landing, 2026-11-18: 0.9 s of extra tracing against 3.1 s). Use 8
  for a release bake of dark interiors. The table is the UNGUIDED boost (`CBK_GUIDE=0`), measured
  before the guide existed:

  | bake | error, 0.05–2 lux (median / worst 10 %) | error, 2–50 lux | extra tracing |
  |---|---|---|---|
  | `--dark-boost 1` (off) | 12.0 % / 49.7 % | 5.1 % / 21.7 % | — |
  | `--dark-boost 4` | 7.4 % / 35.1 % | 3.3 % / 13.3 % | +20 s |
  | `--dark-boost 8` | 5.9 % / 30.0 % | 2.8 % / 11.0 % | +50 s |
  | `--dark-boost 16` | 5.2 % / 26.7 % | 2.4 % / 9.4 % | +100 s |

  Unguided, use 16 for a release bake of a level that is mostly dark interiors; past 16 the gain is below
  what the reference can show. Raising `--bounce-rays` for the whole level buys the same per sample
  and pays for the outdoors too: 512 paths took 362 s, 2048 took 772 s. `--patch-samples` alone
  (256, 1024) changed that flat's raw noise from 31 % to 25 % and 22 %: it is half of the noise,
  the paths are the other half, so raise both together — which is what the boost does.
- **Keep the OptiX denoiser on an NVIDIA card** (`--denoiser auto`). Intel Open Image Denoise left
  about 1.5x the error on the same bakes (18.1 % against 12.0 % without the boost, 10.8 % against
  5.9 % with it).
- **Floors and walls laid of kit pieces need nothing from the level.** The bake joins the pieces of
  one plane (the pooling of rare sky light, the gutters and the denoiser all read across the line
  between two pieces), and keeps a piece that runs through a partition apart on its two sides. Do
  not merge pieces into one mesh for the bake's sake.
- **Small flat tiles stay in the atlas down to half of `--min-texels`** (0.3 m at the default): a
  strip of 0.5 m floor or ceiling tiles is baked like the 4 m pieces beside it. A smaller or
  non-flat piece is lit as an ambient cube; give such a floor piece a size over the limit, or lower
  `--min-texels`.
- **Read the log's warnings before looking at the level.** `… is buried` names a doubled placement
  (two pieces in one slot: one bakes black and z-fights). `asked 5.00 cm texels, … fit 12.23 cm`
  means the pages are full: the texel is what sets how sharp a shadow edge and a corner can be, so
  raise `--pages` if the level needs finer (each page costs memory at bake time and at run time).
- **Memory.** Chernobyl's bake commits about 32 GB. `exit 9` or `cuMemAlloc … out of memory` is
  the system's commit limit, not the GPU: free disk space for the page file and close other
  applications, then bake again.
- **Never bake while the desktop host is open on the project**, and look at the result in the
  `irradiance` and `texels` views (`Lightmap.debug`) before judging it in the picture: a surface
  without a checker in `texels` is not in the atlas.

## See also

- [foliage.md](https://le.codes/docs/api/3d/foliage.md) — the family's vegetation tier: the ground's baked light on cards that
  sway, bend and fade (`Model.load { foliage: true }`)
- [terrain.md](https://le.codes/docs/api/3d/terrain.md) — the terrain as the bake's receiver
- [light.md](https://le.codes/docs/api/3d/light.md) — `baked` / `bakeArea` lamps, shadows on a baked level
- [scene-files.md](https://le.codes/docs/api/3d/scene-files.md) — `env.lightmap`, `lightmap: true | false` on a node, lamps as
  `light: { kind: 'point' }` nodes
- [Bake a level's lighting](https://le.codes/docs/api/cookbook/bake-a-level.md) — one level from an empty project to a bake
