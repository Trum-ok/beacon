<!-- https://le.codes/docs/api/cookbook/ai-generated-assets.md -->
# AI-generated 3D assets (Meshy → GLB → game)

A prop, a character or an animal from a text prompt or a reference image, in the game as a `Model`:
the generator makes a RAW file, `lecodes assets` turns it into a LeCodes-ready GLB, the project
loads it through `asset()`. Written around [Meshy](https://www.meshy.ai) because it has an agent
integration; any generator that hands back a GLB or an FBX (Tripo, Rodin, a marketplace download)
enters the same pipeline at step 2.

- generate a 3D model from a text prompt or a concept image
- bring a Meshy, Tripo or marketplace GLB / FBX into the game
- fix the scale, textures and black materials of a generated model
- give a generated character or animal walk and run animations
- check that a generated model stands on the ground and faces forward
- keep generation costs and licences under control

## When to generate a model (and when not)

- The game needs a model nobody has: "a low-poly fox", "a sci-fi crate", "this concept art as a
  mesh". Search words: text-to-3D, image-to-3D, generate model, AI asset, Meshy.
- NOT for a model you already have as FBX/GLB — that is `lecodes assets convert` / `doctor` alone —
  and not for level geometry (terrain, rooms): generators make single objects.

## The pipeline: generator → raw file → `lecodes assets` → game asset

| Part | Where | What it is |
|---|---|---|
| The generator | the assistant's tool, outside the project's code | Meshy's agent skill (or its MCP server): generate → poll → download. Costs credits per call |
| Raw output | `meshy_output/` (gitignored) | whatever the generator returned: arbitrary scale, 2–4K PNG textures, dense triangles. Never loaded by the game |
| The asset step | `lecodes assets probe / doctor / convert / retarget` | units → metres, texture cap + KTX2, bone cap, LOD levels, clips from another rig |
| The game asset | `assets/<name>/<name>.glb` (committed) | the ONLY file `asset()` points at |
| Code | `Model.load(asset(...))` | nothing generator-specific |

The rule that keeps the project clean: **raw files never sit under `assets/`**, and the game never
loads a file that did not go through `doctor`.

## Steps: generate, fix with `lecodes assets doctor`, animate, load

**0. Connect the generator once** (the person does this, not the assistant — it needs a Meshy
account on a plan with API access):

```
npx skills add meshy-dev/meshy-3d-agent     # the skill lands in .claude/skills/, commit it with the project
echo meshy_output/ >> .gitignore
```

The skill signs in through the browser on first use (`MESHY_API_KEY=msy_…` in the environment
overrides that). Meshy also ships an MCP server (`@meshy-ai/meshy-mcp-server`) with the same
operations as tools — use it when the same setup must work in an assistant that has no skills; in
Claude Code the skill is the lighter choice (nothing loaded until it is needed).

**1. Generate — cheap first, then commit credits.** Ask for a preview (untextured) mesh, look at
it, and only then refine/texture: a textured generation is the expensive call and a bad silhouette
does not get better with a texture. In the prompt state what the engine wants, because fixing it
later is lossy:

- `low poly` / a triangle target (remesh to ~5–15k for a character, ~1–3k for a prop on mobile);
- characters in **T-pose or A-pose**, arms away from the body (rigging fails on a folded pose);
- one object, no ground plane, no background;
- output **GLB** into `meshy_output/<name>/`.

**2. Look before fixing** — `probe` prints the world size, skeleton, clips and textures; `doctor`
without flags only REPORTS (exit 1 when something blocks):

```
lecodes assets probe  meshy_output/fox/fox.glb
lecodes assets doctor meshy_output/fox/fox.glb
```

**3. Fix and write the game asset.** Scale by the size the object has in YOUR game — a generator
has no idea whether the fox is 0.6 m or 60 m, so `--scale-to` (largest dimension, metres) beats
the automatic unit guess:

```
lecodes assets doctor meshy_output/fox/fox.glb \
  --fix --scale-to 0.9 --max-size 1024 --ktx2 --fix-metallic \
  -o assets/fox/fox.glb
```

`--ktx2` needs KTX-Software (`toktx`, or its `ktx` tool) on PATH; without it drop the flag (the PNGs stay, the file is
just bigger). `--fix-metallic` matters for generated PBR: a metallic factor with no
metallic-roughness map renders black without an IBL. A stylised flat-colour asset → `--unlit`.
Many of the same model on screen → add `--lod 0.5,0.2`
([Many characters on screen](https://le.codes/docs/api/cookbook/many-characters-lod.md)). An FBX download goes through
`lecodes assets convert in.fbx -o out.glb` first.

**4. Animation.**

- *Humanoid*: Meshy's rig + animate operations work on humanoids only. Take its rig and its
  clips, or keep the rig and bring clips from any other humanoid (a Mixamo FBX, a mocap pack) —
  the bone names differ, so that is `retarget`, not a by-name merge; `--map auto` joins the two
  rigs through their humanoid avatars:
  `lecodes assets retarget assets/hero/hero.glb --from anims/rifle-run.fbx --map auto`.
  (`convert --clips` is only for clip files authored on the SAME skeleton.)
- *Quadruped / creature*: the generator will not animate it. Take the clips from an animated donor
  of a similar shape (wolf → fox, lion → cat):

  ```
  lecodes assets retarget assets/fox/fox.glb --from donors/wolf.fbx --map auto \
    --clips Walk Run Idle -o assets/fox/fox.glb
  ```

  The target needs a skeleton: a static generated mesh has none, so an unrigged creature is a prop
  until someone rigs it (Blender, or a generator that rigs quadrupeds).
- *Prop*: nothing to do.

**5. Load** — ordinary SDK code, inside an async function (an app bundle has no top-level
`await` — [conventions](https://le.codes/docs/api/conventions.md#no-top-level-await)):

```ts
const main = async () => {
  const scene = new Scene()
  scene.add(Light.sun())
  const fox = await Model.load(asset('./assets/fox/fox.glb'))
  fox.position = [0, 0, -3]
  scene.add(fox)
  fox.anim.playLoop('Walk')            // clip names: what `probe` printed
  scene.open()
}
main()
```

## Verify: size, ground, facing and clips on a desktop render

Status (2026-09-19): the LeCodes half — `doctor`, `convert`, `retarget --map auto` onto a Meshy
quadruped — is what the asset tool was tuned on (the `lecodes-assets` README, *Retarget*). Steps
2, 3 and 5 were re-run 2026-09-30 on a stand-in (the glTF sample fox, 155 units long): `doctor
--fix --scale-to 0.9 --ktx2 …` wrote a 0.9 m GLB with a KTX2 texture that loaded and played its
clips on the desktop host. The Meshy half is described from Meshy's own docs and has not been run
from this repo; there is no reference project yet.

- `lecodes assets doctor assets/fox/fox.glb` → no blocking findings, the reported size is the one
  you asked for.
- Pixels: `lecodes render --desktop --view iso --png fox.png` (headless `render` is JSON-only for
  3D — it proves the model loaded and where it stands, not how it looks). Check three things on the
  image: it stands ON the ground (origin at the feet, not the centre), it faces the way the game
  moves it (a node's forward is −Z — a model built facing +Z walks backwards; fix with a parent
  node rotated 180°, not by re-generating), materials are not black.
- Animated: one screenshot proves nothing about a clip. Run a `--desktop --script` flow that plays
  the clip and shoots every few frames — steps like `{ "frames": 10, "screenshot": "walk-01.png" }`
  (fixed 1/60 steps, so the strip is the same on every run). Feet sliding, a folded spine or a head
  turned backwards after `retarget` show up there.
- Keep the prompt, the generator's task id and the exact `doctor` command in
  `assets/<name>/SOURCE.md`: a re-generation never returns the same mesh, so the recipe of the file
  is the only way to redo it.

## Traps: credits, random scale, texture weight, licence

- **Credits are real money and every call spends them.** Preview before refine, never loop
  "generate until it looks right" without asking the person, and check the balance first. One good
  image-to-3D from a concept beats ten text-to-3D retries.
- **Scale is random.** Skipping `--scale-to` gives a 40 m crate or a 2 cm hero; physics shapes
  fitted to the model inherit the mistake.
- **Textures are the weight, not the triangles.** ONE uncompressed 4K RGBA map is 64 MB of GPU
  memory before mips, and a PBR set is three or four of them; `--max-size 1024` (512 for small
  props) + `--ktx2` is the default for a mobile game.
- **Generated topology is triangle soup**: fine for props and distant characters, poor for
  close-up deformation — elbows and knees collapse. Remesh in the generator BEFORE rigging: the
  skin weights belong to the vertices a remesh throws away.
- **One mesh, baked look.** Eyes, clothes and weapon come fused into the body with lighting
  painted into the base colour; do not plan gameplay that swaps parts of a generated character.
  Generate the weapon as its own model and attach it to a bone node.
- **`asset()` is a compile-time macro**: the path is a string literal and a missing file is a
  compile error — write the GLB (step 3) before the code that loads it.
- **Licence**: what you may ship depends on the generator plan the model was made on (Meshy's free
  tier is CC BY 4.0). Record the plan in `SOURCE.md`.

## See also

- [Model](https://le.codes/docs/api/3d/model.md) · [Animation](https://le.codes/docs/api/3d/animation.md) · [Physics](https://le.codes/docs/api/3d/physics.md) (collider fit)
- [`asset()`](https://le.codes/docs/api/globals.md#load-a-file-that-ships-with-the-project-asset)
- [Many characters on screen (culling + LOD)](https://le.codes/docs/api/cookbook/many-characters-lod.md)
- `lecodes assets <command> --help` — the full flag list of every step above
