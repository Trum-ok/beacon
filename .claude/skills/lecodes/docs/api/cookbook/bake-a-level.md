<!-- https://le.codes/docs/api/cookbook/bake-a-level.md -->
# Bake a level's lighting

The reference for every call and flag is [lightmap.md](https://le.codes/docs/api/3d/lightmap.md). This recipe is the
order of work and the decisions along it, as proven on two levels of the `lightcheck` project
(a school: 1 270 statics, 76 lamps, two atlas pages; a shooting range: 2 036 statics, 42 lamps,
one page) on 2026-10-27. Every number below is from those bakes.

## 1. What the bake wants from the level

A static is any `model` / `mesh` node of a scene file that nothing moves (no `Physics`, no
`CharacterController`); `lightmap: true | false` overrides the rule per node. The bake needs:

- **Lightmap UVs** — none to prepare: `lecodes lightmap bake` unwraps every referenced GLB that has
  no `TEXCOORD_1` before it starts (`lecodes assets unwrap` by hand). A file that has them is never
  touched.
- **Lights in physical units.** The sun in lux, lamps in lumens (`Light.point({ bakeArea })` for a
  ceiling panel), the sky as the scene's IBL. A lamp is baked only if it exists when `Lightmap.load`
  fires: a lamp created by an aspect that bails out early is a lamp the bake never sees. The log's
  `N lamp(s) baked` line is the check — `0 lamp(s)` on a level with lamps is a bug in the level, not
  in the bake (the school lost all 76 to a guard on a removed SDK getter).
- **Emission**: `emissiveNits` (what emission 1.0 is worth in cd/m²) and `emissiveBake: false` when
  the panels are decoration and the lamps under them do the lighting.

## 2. First bake: the layout before the light

```
lecodes lightmap bake --entry school.ts --name school --out assets/school/lightmap --split --dry-run
```

`--dry-run` lays the atlas out and stops: seconds, nothing written. Read three lines of its log:

- `atlas 4096 x 2 page(s): 945 rects, 5.00 cm texels, 28% of the last page used` — pages and the
  texel the level settled on. The bake never takes more pages than `--pages`; it coarsens the texel
  instead and says so (`asked 5.00 cm, … fit 5.95 cm`).
- `fill: … texels in rects … = 76% of the rects` — how much of the rect area holds texels. Under
  50 % means the unwraps are shredded into micro-charts; the bake packs charts per mesh, so this is
  about the files' geometry, not the packing.
- `N record(s) … get no rect` — what leaves the atlas for ambient cubes: the small (`--min-texels`),
  the thin (`--thin-texels`), your `--cube` patterns. Each line names the kinds and counts, so a
  surprise (a door, a cabinet) shows here before it shows in a render.

Then the real bake, the same command without `--dry-run`. Times to expect on an RTX 4070 Ti: the
range 29 s, the school 53 s — the GPU part is a fifth of it, the rest is writing the pages (BC6H,
mips, probe maps). List the files it names in `env.lightmap` (the command prints the block).

## 3. Texel density and pages

Ask finer than you need with the pages capped: `--texel 0.04 --pages 1` on a level that fills
83 % of one page at 5 cm settles at 4.58 cm (`912 records fit 4.58 cm on 1 page(s)`). Two things
the same log line tells: more rects (a finer texel keeps more records out of the thin rule) and
fewer "finer texels for small surfaces" (`--detail-texels` gives small surfaces up to 3x the
density only in the room the pages have left). If small props matter more than walls, keep the
texel and raise `--detail-texels` instead.

## 4. Round and narrow things: ambient cubes, not texels

A tube 5 cm across at 5 cm texels is a strip of one to three texels around a round surface: it
cannot hold the light's change around the tube, and the two edges of the strip meet on the uv seam
with different light — two probes 5 mm apart on the range's railing read 334 and 253 lux. The bake
takes such meshes out of the atlas by itself (`--thin-texels 4`: no chart wider than four texels
across) and lights them where they stand with ambient cubes: six sides, a cube per metre along a
long one (`--object-slab`), blended per pixel. On the range the rule took 106 records (pipes, fan
blades, gun barrels, floor stripes, the railing), in the school 23 (blinds, one thin pillar), and no
crate or door. To take more by hand — every pipe, say — use the key patterns:

```ts
env: { lightmap: { data: asset('…/range.bake'), /* … */ cube: ['SM_pipe', 'SM_fence'] } }
```

or `--cube "SM_pipe|SM_fence"` on the command, or `lightmap: 'cube'` on one node. A cube has no
shadow of the object on itself, so a cabinet with niches is not a candidate; a railing is. Check
the verdicts in the dry run before you bake.

## 5. Reading a bad spot

Find the texel first, then the layer. In a baked level a probe on the surface under the cursor
(`Lightmap.probe(x, y)`, logged as `[probe] key … page 0 texel 2723,1888 uv1 … world …`) names
the record and the texel. Then bake once more with `--debug-dir <dir outside the project>` and
`lecodes lightmap inspect --key <record> --layer irradiance,sun,sky,lamps,bounce,visibility`: the
PNG per layer shows which source the spot belongs to. Typical findings: the `sun` layer alone —
a crack between modules lets the sun through; `bounce` alone, one texel — a firefly, gone with
another `--seed` or a denoised `--denoise no-sun`; a bright first row of a rect — the chart's edge
texel mixing with its neighbour, the thin rule or `cube` for that mesh. Two bakes with different
`--seed` through `lecodes lightmap diff` measure noise per record; a dark room's bounce reads 100 %+
noise at 64 bounce rays and halves with each doubling, which is what `--bounce-rays 128` and the
denoiser are for.

## 6. Movers and the rest

Everything that moves reads the light grid (`--volume 1`, `lightmap.lgrid`): the baked ambient
light per cubic metre, with links that stop it bleeding through walls; the real-time sun and the
unbaked lamps (`Light.point({ baked: false })`) stay on movers. Reflection probes
(`--probe-spacing 4`) are placed one per room (`--probe-indoor` keeps only the roofed ones on a
level that is mostly outdoors). Neither needs a rebake when a mover changes — only the statics,
the lights and the sky do.

## 7. Which GPU

`lecodes-bake` traces with OptiX on an NVIDIA card and with Vulkan ray query on any other card that
has hardware ray tracing (Radeon RX 6000 and up, Arc), with the driver alone installed; `--tracer`
forces one. The two agree to float rounding (the school: 0.004 % on per-record means). The AI
denoiser is OptiX's on NVIDIA and Intel Open Image Denoise elsewhere (`--denoiser`); the first
Vulkan run on a machine spends a few seconds compiling the pipeline, cached afterwards.

## Traps

- **A lamp that is not there at `Lightmap.load`** bakes nothing and warns nothing beyond
  `0 lamp(s) baked`. Read that line every time.
- **Keys are node paths.** Renaming or re-nesting a node, or giving it physics, loses its records
  silently — rebake after a scene edit.
- **Old bakes do not load after the bake tool changes its files** (`.bake` version, `uv1`): the SDK
  warns `rebake` and leaves those statics unlit. One bake per level fixes it.
- **A `.fixed.glb` next to a `.glb`** is a leftover of the old doctor flow; the scene loads the
  original, the bake unwraps it in place. Delete the copies.
- **`--debug-dir` inside the project** is swept into the bundle unless it is a `.lightmap/` folder;
  the layers are gigabytes, keep them outside.
