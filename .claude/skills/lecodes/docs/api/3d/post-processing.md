<!-- https://le.codes/docs/api/3d/post-processing.md -->
# Post-processing

The look of a 3D scene as one object, `scene.postProcessing`: tone mapping, colour grading, a LUT,
the look on an HDR display, bloom, vignette, ambient occlusion, screen-space reflections and depth
of field (what Unity's and Unreal's post-process volumes hold). Set it at construction
(`SceneOptions.postProcessing`), change it live afterwards. The scene's own light (`ibl`,
`environmentIntensity`, `exposureCompensation`, `fog`) and render quality (`antialias`,
`renderScale`) stay on [`Scene`](https://le.codes/docs/api/3d/scene.md).

- make the scene look warmer, colder, punchier or more washed out
- apply a colour LUT exported from DaVinci Resolve or Photoshop
- make bright lights and emissive surfaces glow
- darken the edges of the screen, a damage pulse
- add contact shadows in creases and under objects
- blur the background and keep a character in focus
- reflect the lamps in a wet, glossy floor
- keep bright colours from washing out to white
- make the picture brighter on an HDR screen (a MacBook Pro's XDR display), or keep it close to SDR

**Platforms:** iOS, Android, desktop, the web player; on the web (Web Lite) and in headless tests
every field is accepted and does nothing.

## At a glance

```ts
const scene = new Scene({
  skybox: '#3a78d8',
  postProcessing: {
    toneMapping: 'neutral',
    whiteBalance: { temperature: 0.15 },
    contrast: 1.15,
    saturation: 1.1,
    lut: asset('./look.cube'),
    hdr: { strength: 0.6, paperWhite: 1.5 },
    bloom: { intensity: 0.3 },
    vignette: { midPoint: 0.4, feather: 0.6 },
    ambientOcclusion: { radius: 0.6 },
    depthOfField: { focusDistance: 4, aperture: 2, strength: 3 },
  },
})
scene.add(Light.sun(), Mesh.box({ material: Material.lit({ color: '#ff5555' }) }))
scene.open()

scene.postProcessing.saturation = 0.6                            // one field, live
scene.postProcessing.apply({ toneMapping: 'filmic', bloom: { intensity: 0.1 } })   // several: the named ones only
scene.postProcessing.depthOfField = { focusDistance: 2 }        // a focus pull: write it every frame
scene.postProcessing.reset()                                     // back to the engine's own look, every effect off
```

## Change the look at runtime: field writes, `apply`, `reset`

```ts
scene.postProcessing                       // the object (read-only property: assigning to it throws)
scene.postProcessing.<field> = value       // one field
scene.postProcessing.apply(options): this  // the fields named in `options`, nothing else
scene.postProcessing.reset(): this         // every field to its default
scene.postProcessing.<field>               // the current value (a feature that is off reads `false`)
```

- **`apply` is a merge at every level.** `apply({ bloom: { intensity: 0.4 } })` changes one bloom
  knob and keeps the others; `apply({ whiteBalance: { tint: 0.1 } })` keeps the temperature. A
  field left out is left alone. `SceneOptions.postProcessing` is the same `apply` over the defaults.
- **A feature is `true`, `false` or an object.** `true` turns it on with its defaults (or the knobs
  it already had); `false` turns it off; an object turns it on with those knobs over the current
  ones. Reading a feature gives its full knob set, or `false`.
- **There is nothing to assign.** `scene.postProcessing = { ... }` throws — a whole-object write
  would have to decide what happens to the fields it does not name, and the two readings ("reset
  them", "keep them") are both reasonable. `apply` keeps, `reset` resets, and you say which.

## Which effects are cheap to animate: grading vs live band

The engine treats the fields in two ways, and it decides what you may animate every frame:

- **The grading band** — `toneMapping`, `exposure`, `whiteBalance`, `contrast`, `saturation`,
  `vibrance`, `shadows` / `midtones` / `highlights` / `ranges`, `slope` / `offset` / `power`,
  `curves`, `lut`, `hdr` — is baked into ONE 3D lookup table that the frame samples anyway. Per
  frame it costs nothing; a **change** re-bakes a 32³ table on the CPU, a few milliseconds. So field
  writes are coalesced: writing three fields in one handler bakes once, at the end of the handler,
  and the values are quantised to 1/1000 (`hdr` to 0.05) so a tween that barely moves bakes
  nothing. A blend between two looks over a second (a few dozen bakes) is fine; a grading field
  driven every frame for a minute is not what this is for.
- **The live band** — `bloom`, `vignette`, `ambientOcclusion`, `screenSpaceReflections`,
  `depthOfField` — is a set of view options: written to the engine at once, free to animate.

`apply` sends the grading band immediately (one bake), not at the end of the handler.

## Tone mapping and exposure: `toneMapping`, `exposure`

```ts
toneMapping?: 'aces' | 'neutral' | 'linear' | 'filmic'   // default 'aces'
exposure?: number                                        // post-exposure, stops; default 0
```

The scene is lit in physical units (a sun of 100 000 lux, a lamp of 800 lumens). The tone mapping
operator is what folds that range into the display's: everything before it works with light,
everything after it with the pixels you see.

- `'aces'` — the legacy ACES tone mapper, the default. The film look: bright colours desaturate towards
  white, so HDR fire reads pale.
- `'neutral'` — Khronos PBR Neutral. Keeps hue and saturation until very bright; the choice when
  colours must stay what the material says (product shots, flat-colour art).
- `'linear'` — clips each channel. The look of an engine without a tonemapper: saturated, and
  everything above white is lost.
- `'filmic'` — the Uncharted 2 curve.

There are **two exposures**, and they do different things. The camera's
[`exposureCompensation`](https://le.codes/docs/api/3d/camera.md#exposure) scales the *light* — bloom, fog and the sun's
highlight all see it — and is the one to expose a dark interior with. `postProcessing.exposure`
scales the *finished picture*, after bloom: a fade to white, a flash, a day-to-dusk grade.

## Colour grading: warmer, colder, contrast, saturation

```ts
whiteBalance?: { temperature?: number; tint?: number }   // -1..1 each; default 0
contrast?: number                                        // 0..2; default 1
saturation?: number                                      // 0..2; default 1
vibrance?: number                                        // 0..2; default 1
shadows?: [r, g, b]; midtones?: [r, g, b]; highlights?: [r, g, b]   // default [1, 1, 1]
ranges?: { shadows?: [start, end]; highlights?: [start, end] }      // default [0, 0.333], [0.55, 1]
slope?: [r, g, b]; offset?: [r, g, b]; power?: [r, g, b]           // default [1,1,1], [0,0,0], [1,1,1]
curves?: { shadowGamma?: [r, g, b]; midPoint?: [r, g, b]; highlightScale?: [r, g, b] }   // default [1, 1, 1] each
```

The adjustments of a grading suite, applied in this order before the operator:

1. `whiteBalance` — `temperature` on the blue / yellow axis (-1 is 50 000 K, cool; 1 is 2 000 K,
   warm), `tint` on the green / magenta axis.
2. `shadows` / `midtones` / `highlights` — a linear RGB multiplier per tonal zone: `[1, 1, 1.05]`
   on the shadows and `[1.05, 1, 0.95]` on the highlights is the classic cool-shadows / warm-lights
   split. `ranges` says where the zones fade into each other, in 0..1 of the luminance.
3. `slope` / `offset` / `power` — the ASC CDL, which is the lift / gamma / gain of a grading tool:
   `slope` multiplies (gain), `offset` adds (lift), `power` is the exponent (gamma). In log space.
4. `contrast` — in log space, around middle grey.
5. `vibrance`, then `saturation` — vibrance spares what is already saturated, saturation does not.
6. `curves` — a per-channel curve in three numbers: a gamma on the shadows, the point where the
   shadows stop, a scale on the highlights.

Every default is the identity, so a scene that sets none of them is the engine's own look and
costs no table at all.

### Apply a LUT from a grading tool: `lut`

```ts
lut?: string | null        // asset('./look.cube'), or a bare staged filename; null removes it
```

A 3D LUT exported by DaVinci Resolve, Photoshop or any tool that writes the `.cube` format
(`LUT_3D_SIZE n`, then n³ lines of `r g b`). It is applied **last**, after the operator, in
display-referred sRGB — the same convention as Unity's Color Lookup, so a LUT built against a
screenshot of your scene applies as designed (on an HDR display it grades the operator's curve
before the stretch to the headroom — [below](#on-an-hdr-display-hdr)). `DOMAIN_MIN` /
`DOMAIN_MAX` are honoured; a 1D LUT (`LUT_1D_SIZE`) is rejected, and a file the engine cannot read
logs `[grading] …` and leaves the look as it was. The file is parsed once; swapping it is a bake
like any other grading change.

## On an HDR display: `hdr`

```ts
hdr?: {
  strength?: number        // how much of the picture reaches for the display's peak, 0..1; default 0.35
  paperWhite?: number      // where white lands, × SDR white, 1..8; default 1
}
```

On desktop on macOS, in a visible window on a screen with headroom above SDR white (Apple's XDR
panels, an external display in HDR mode), the 3D renders past SDR white: 1.0 stays the white of the
UI and of a diffuse white surface, and the operator is stretched so the sun, emissives and
speculars climb toward the display's peak. `hdr` says how:

- `strength` (0..1, default 0.35) — how much of the picture reaches for the peak. 0 touches only
  what SDR clipped: the SDR grade kept exactly, but a mostly mid-tone frame then looks flat next to
  its one bright spot. 1 lifts nearly everything above black. A sunlit exterior takes 1, a dim
  interior wants less.
- `paperWhite` (1..8, default 1) — where white lands, as a multiple of SDR white: the "HDR
  brightness" of a console calibration screen, where 1.5–2 is the norm. It scales the whole
  picture, and highlights still climb above it. At 1 a white wall is as bright as the UI's white —
  faithful, and dim next to what "HDR on" is expected to look like.

`strength` decides how much of the picture reaches for the peak; `paperWhite` decides where the
picture starts. Both are grading fields: a change is a bake, and they reach the engine in 0.05
steps, so a settings slider bakes once per step, not once per pixel of travel. A
[`lut`](#apply-a-lut-from-a-grading-tool-lut) grades the operator's curve before the stretch, so the
look holds in the highlights.

```ts
scene.postProcessing.hdr = { paperWhite: 1.8 }   // an "HDR brightness" slider; the strength is kept
```

::: note Note
everywhere else the 3D is SDR — iOS, Android, the web, the web player, desktop on
Windows and Linux, a hidden or scripted desktop run (`render --desktop`, `test --desktop`, a
flow), headless tests. `hdr` is stored and reads back there, and changes nothing on screen.
Whether the display has any headroom — the thing to branch content on — is
[`device.hdr`](https://le.codes/docs/api/runtime/device.md#hdr-display-devicehdr).
:::

## Make bright lights glow: `bloom`

Bright lights, emissive surfaces and sunlit highlights glow past their edges.

```ts
bloom?: boolean | {
  intensity?: number       // how much of the blurred highlights is added back, 0..1; default 0.2
  threshold?: boolean      // only what is brighter than 1.0 after exposure blooms; default true
  highlight?: number       // clamp of one pixel's contribution; default 1000
  levels?: number          // depth of the blur chain, 1..12: how far the glow spreads; default 6
  quality?: 'low' | 'medium' | 'high' | 'ultra'   // the blur's sample count; default 'medium'
  lensFlare?: boolean      // ghosts + halo around the brightest spots; default false
  dirt?: Texture | null    // a "dirty lens": this texture multiplied into the glow; default none
  dirtStrength?: number    // 0..1; default 0.2
}
```

Bloom reads the HDR picture before tone mapping, which is why it knows that the sun is a thousand
times brighter than a lamp. `threshold: false` lets everything glow a little — the soft, dreamy
look; `highlight` is the fix when a few emissive pixels flicker; `dirt` is the smudged-lens look of
a `Texture.load(...)`.

## Darken the screen edges: `vignette`

```ts
vignette?: boolean | {
  midPoint?: number        // how far from the centre the darkening starts, 0..1; default 0.5
  roundness?: number       // 0 follows the aspect ratio, 1 is a circle; default 0.5
  feather?: number         // softness of the edge, 0..1; default 0.5
  color?: ColorInput       // the colour at the edge; default black
}
```

A uniform of the grading pass, outside the table: free to animate (a heartbeat, a damage pulse).

## Contact shadows in creases: `ambientOcclusion`

```ts
ambientOcclusion?: boolean | {
  intensity?: number       // strength of the darkening; default 1
  radius?: number          // how far the occlusion reaches, metres; default 0.3
  power?: number           // falloff contrast; > 1 tightens it into the crease; default 1
  quality?: 'low' | 'medium' | 'high' | 'ultra'   // sample count; default 'medium'
}
```

The contact darkening in creases and where props meet the ground. Without it an image-based light
lights a crease exactly as brightly as an open face, so everything reads as pasted onto the floor
rather than standing on it. `radius` is in world metres and is the one knob that must follow the
scene's scale: ~0.3 for objects on a table, ~0.6–1 for a yard of crates and containers. It earns
its place in interiors and dense prop clusters; on an open sunlit yard it is marginal (it only
attenuates the ambient term, and sunlight is not ambient).

## Reflections on a glossy floor: `screenSpaceReflections` {#screen-space-reflections}

```ts
screenSpaceReflections?: boolean | {
  maxDistance?: number     // metres a ray travels before giving up; default 3
  thickness?: number       // metres a surface is assumed to extend behind its depth; default 0.1
  stride?: number          // pixels per ray step: 1 exact and slow, 2..4 the usual; default 2
}
```

Glossy surfaces reflect what is on screen, by a ray march through the depth buffer — a wet floor
reflecting the lamps above it. The limits are the classic ones: nothing off screen reflects, a
reflection ends at the frame's edge, and a low-roughness surface shows the ray's grain (a larger
`stride` is cheaper and grainier). Where a ray misses, the image-based reflection stays.

> **Which materials reflect.** The engine traces reflections only for materials whose definition
> says `reflections : screenspace` (a shader material property; the default is `default` =
> image-based reflections only). The built-in materials (`Material.lit()` and friends) do not say
> it yet, so with them the option lands on the view and nothing reflects. An app's own shader
> ([`Material.load`](https://le.codes/docs/api/3d/material.md#custom-shaders-uniforms)) can: add the line to its `.mat`, and
> that material reflects while the option is on, and falls back to the image-based reflection
> while it is off. A per-pixel ray is a real cost on a phone, not measured yet.

## Blur the background, focus on a subject: `depthOfField`

```ts
depthOfField?: boolean | {
  focusDistance?: number   // metres from the camera to the plane in focus; default 10
  aperture?: number        // the f-number the blur should look like; default 2.8, smaller = shallower
  strength?: number        // multiplier on the blur; default 1 = the physics of the camera's lens
}
```

The camera focuses at `focusDistance`; everything in front of and behind that plane blurs as a
lens would, bokeh keeping its light (the pass runs on the HDR picture). `aperture` is the f-number
the blur should *look* like: the engine scales the blur instead of opening the camera's real
aperture, so the exposure does not move.

The physics are honest and therefore mild. A game camera is a wide lens — a 60° field of view is a
21 mm lens — and a wide lens blurs little: at f/1.4 and a focus of 2.5 m, a prop 9 m away blurs by
about 2 px of a 600 px frame. `strength` is the artistic multiplier for the look a 50 mm lens would
give; 3–4 at fov 60° reads as cinematic. All three are live: a focus pull is `focusDistance`
written every frame, from the distance to whatever the camera is looking at.

```ts
class FocusOnTarget extends System<'focus', Scene> {
  target!: Node
  update() {
    const d = this.target.position.sub(this.scene.camera.position).length()
    this.scene.postProcessing.depthOfField = { focusDistance: d }
  }
}
scene.system(FocusOnTarget, { target: hero })
```

## Overlay scenes, HDR displays, the web

- An overlay scene (`scene.createOverlay()`) takes its parent's grading — one look per picture;
  its bloom, vignette and the rest of the live band are its own.
- The web player runs the full engine: every effect works there (ambient occlusion is the engine's
  SAO). Web Lite draws on the lite 3D engine, which has no post-processing stack: every field is
  accepted, reads back, and changes nothing on screen.
- On an HDR display (desktop on macOS, a visible window on an XDR screen; SDR everywhere else) the
  operator is stretched to the screen's headroom the way [`hdr`](#on-an-hdr-display-hdr) says, and
  `lut` grades the operator's curve before the stretch, so the look holds in the highlights. An
  overlay takes its parent's `hdr` with the rest of the grading.

## See also

- [Scene](https://le.codes/docs/api/3d/scene.md) — `SceneOptions`: the light, the sky, fog, render quality
- [Camera](https://le.codes/docs/api/3d/camera.md) — `exposureCompensation`: the exposure of the light, as opposed to `exposure` here
- [Material](https://le.codes/docs/api/3d/material.md) — `roughness` / `metallic`: what reflections and bloom have to work with
- [Texture](https://le.codes/docs/api/3d/texture.md) — a `dirt` texture for the bloom
