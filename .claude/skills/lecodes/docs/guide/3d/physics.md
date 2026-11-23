<!-- https://le.codes/docs/guide/3d/physics.md -->
# Physics

Step 4 of the 3D track. So far everything in the yard has stayed exactly where you put it and passed straight through everything else. Now we add **3D physics**: crates start falling and colliding, the fox starts walking on her own legs and bumping into things, and a green zone starts counting what got pushed into it.

Physics in le.codes is [aspects](https://le.codes/docs/api/core/aspects.md) on nodes, and there are only four:

- **`Shape`** — collision geometry (and finger geometry: it's the one you already [attached for taps](https://le.codes/docs/guide/3d/camera.md#pick));
- **`Physics`** — a rigid body: `static`, `dynamic` or `kinematic`;
- **`Trigger`** — a sensor zone: never blocks movement, just reports who entered;
- **`CharacterController`** — a player capsule: walks, slides along walls, steps up stairs.

`Shape` goes **first**: the other three throw without it.

## First bodies

A rigid body is two aspects in a row: a shape and `Physics`. The floor gets `motion: "static"` (never moves), the crates get the default `dynamic` (gravity, collisions, mass):

```ts
// The world's setup: gravity (the default already is -9.81 — shown for clarity)
Physics.configure({ gravity: [0, -9.81, 0] })

const scene = new Scene({ skybox: "#1b2233" })
scene.add(Light.sun({ direction: [-1, -2, 0.7], intensity: 90000, shadowsQuality: 2 }))

// The floor is a body too: Shape (a box, HALF-extents) + static Physics. Without it the crates fall forever
const floor = Mesh.plane({ material: Material.lit({ color: "#2f4a35", roughness: 1 }), normal: [0, 1, 0], scale: 24, receiveShadows: true })
  .aspect(Shape, { box: [12, 0.05, 12] })
  .aspect(Physics, { motion: "static" })
scene.add(floor)

// The stack: Shape {} fits a box to the mesh, Physics makes it dynamic. Order matters: Shape first
const wood = Material.lit({ color: "#b5854b", roughness: 0.8 })
for (let i = 0; i < 5; i++) {
  scene.add(
    Mesh.box({ material: wood, size: 0.6, position: [0, 0.3 + i * 0.62, 0], eulerAngles: [0, i * 12, 0], castShadows: true })
      .aspect(Shape, {})
      .aspect(Physics, { mass: 1 }),
  )
}

scene.camera.position = [0, 3, 6]
scene.camera.lookAt([0, 1, 0])
const label = UIText(Physics.supported ? "Tap a crate to shove it, tap the ground for a new one" : "This host has no physics")
  .style({ fontSize: 13, color: "#c7ccd6" })
const hud = UIWidget(label).style({ top: "comfort-top", left: 16, right: 16 })
scene.widgets(hud)
scene.open()

const ground = new Plane([0, 1, 0], [0, 0, 0])
scene.addEventListener("click", ev => {
  const ray = scene.camera.getRay(ev.clientX, ev.clientY)
  const hit = Physics.raycast(ray.origin, ray.dir, 100)
  if (hit?.node && hit.node !== floor) {
    // A dynamic body is moved by impulse, not by position: physics owns the transform
    hit.node.get(Physics)?.applyImpulse(ray.dir.normalize().scale(5))
    return
  }
  const t = ground.intersectRay(ray)
  if (t === null) return
  const p = ray.getPoint(t)
  scene.add(
    Mesh.box({ material: wood, size: 0.6, position: [p.x, 4, p.z], eulerAngles: [20, 40, 0], castShadows: true })
      .aspect(Shape, {}).aspect(Physics, { mass: 1 }),
  )
})
```

- **Aspect order: `Shape` → `Physics`.** The other way round throws "Physics requires a Shape aspect". It's the most common typo in physics code.
- **`box` takes HALF-extents**, in world units, and the node's `scale` doesn't touch them. A 1×1×1 `Mesh.box()` is covered by `box: [0.5, 0.5, 0.5]` — or just `{}` to fit the shape to the mesh automatically.
- **Physics owns a dynamic body's transform.** Assigning `position` to one every frame means fighting the simulation: the body jitters and tunnels through walls. Move it with `applyImpulse` (an instant shove) or `physics.velocity` — *reading* `position` is always fine, the engine keeps it current.
- **`Physics.configure()` is the world's setup.** `gravity` applies whenever you call it; `maxBodies` (4096 by default) only before the first body exists — raise it before a big level loads.
- `Physics.supported` — a host may ship without physics, and then everything on this page **silently does nothing** (aspects attach, velocities read zero, no events fire). If gameplay depends on physics, check the flag and tell the user.
- Mass only means anything for `dynamic`. A heavier body moves less under the same impulse — impulses are in kg·m/s.

:::note
Bodies aren't destroyed along with the mesh: `scene.remove(node)` takes the node out of the draw set, but the body lives until `node.destroy()`. If you spawn a lot, remember to delete.
:::

## Kinematic bodies and triggers

Not everything that moves should fall. A **kinematic** body is driven by you: gravity ignores it, nothing can shove it, but it shoves everything else — platforms, doors, lifts, pistons. A **trigger** doesn't obstruct movement at all: it only reports who entered and who left:

```ts
const scene = new Scene({ skybox: "#1b2233" })
scene.add(Light.sun({ direction: [-1, -2, 0.7], intensity: 90000, shadowsQuality: 2 }))
scene.add(Mesh.plane({ material: Material.lit({ color: "#2f4a35", roughness: 1 }), normal: [0, 1, 0], scale: 24, receiveShadows: true })
  .aspect(Shape, { box: [12, 0.05, 12] }).aspect(Physics, { motion: "static" }))
scene.camera.position = [0, 4.5, 6.5]
scene.camera.lookAt([0, 0.3, 0])

// A kinematic body: it doesn't fall and can't be pushed, but it pushes others. Drive it by assigning position —
// from updateBefore, so this frame's physics step already sees where it went
class Sweep extends Aspect<"sweep"> {
  t = 0
  updateBefore(dt: number) {
    this.t += dt
    this.node.position = [-3 + (Math.sin(this.t * 0.6) + 1) * 2, 0.3, 0]
  }
}
const sweeper = Mesh.box({ material: Material.lit({ color: "#5e9eff", roughness: 0.6 }), size: [0.3, 0.6, 2.4], position: [-3, 0.3, 0], castShadows: true })
  .aspect(Shape, {}).aspect(Physics, { motion: "kinematic" }).aspect(Sweep)
const crate = Mesh.box({ material: Material.lit({ color: "#b5854b", roughness: 0.8 }), size: 0.6, position: [-1, 0.3, 0], castShadows: true, name: "crate" })
  .aspect(Shape, {}).aspect(Physics, {})

// A trigger: a sensor zone. Bodies pass through it, but enter/exit arrive
const zone = Mesh.box({ material: Material.unlit({ color: "#34c759" }), size: [2, 0.02, 2], position: [2, 0.01, 0], name: "zone" })
  .aspect(Shape, { box: [1, 0.5, 1] }).aspect(Trigger)
scene.add(sweeper, crate, zone)

const inside = new Set<Node>()
const label = UIText("in the zone: 0 · tap the ground to drop a ball").style({ fontSize: 13, color: "#c7ccd6" })
const refresh = () => { label.text = `in the zone: ${inside.size} · tap the ground to drop a ball` }
zone.addEventListener("enter", other => { inside.add(other); refresh() })
zone.addEventListener("exit", other => { inside.delete(other); refresh() })

const hud = UIWidget(label).style({ top: "comfort-top", left: 16, right: 16 })
scene.widgets(hud)
scene.open()

const rubber = Material.lit({ color: "#FF4032", roughness: 0.6 })
const ground = new Plane([0, 1, 0], [0, 0, 0])
scene.addEventListener("click", ev => {
  const ray = scene.camera.getRay(ev.clientX, ev.clientY)
  const t = ground.intersectRay(ray)
  if (t === null) return
  const p = ray.getPoint(t)
  scene.add(Mesh.sphere({ material: rubber, radius: 0.25, position: [p.x, 3, p.z], castShadows: true, name: "ball" })
    .aspect(Shape, { sphere: 0.25 }).aspect(Physics, { mass: 0.5 }))
})
```

Three motion types — and different ways to drive them:

| `motion` | Who moves it | How |
|---|---|---|
| `static` | nobody | nothing — floors, walls, tree trunks |
| `dynamic` | the simulation | `applyImpulse`, `velocity` |
| `kinematic` | you | `position` — every frame or once |

- **You drive a kinematic body by assigning `position`.** There is no separate method: a write to `position` reaches the body, and a platform moved every frame pushes the crates in its way. Write it from an aspect's `updateBefore` — the early phase, before the physics step — so the step pushes with this frame's position, not last frame's.
- **`enter` / `exit` fire on **both** nodes of the contact**, with the other participant as the argument. A trigger needs a `Shape` (and is static); a body needs `Shape` + `Physics`; two triggers never see each other.
- **Track who's inside with a set, not a counter.** A `Set` survives repeated `enter` events (a body can bounce on the boundary) and always knows the exact membership — a counter drifts eventually.
- A trigger can move: `zone.position = point` carries the node and its sensor — that's how moving pickup zones are built.
- Contacts carry no impact force in the event: if you need collision "loudness", compare `velocity` before and after — or just read the speed at the moment of `enter`.

## The character

The fox could be a dynamic body — and she'd topple over, bounce off crates and wedge herself into corners. Characters get their own aspect: **`CharacterController`**, a capsule that slides along walls, climbs steps and never falls on its side. All you give it is a velocity, every frame — "walking that way at 2.5 m/s":

```ts
const scene = new Scene({ skybox: "#1b2233" })
scene.add(Light.sun({ direction: [-1, -2, 0.7], intensity: 90000, shadowsQuality: 2 }))
scene.add(Mesh.plane({ material: Material.lit({ color: "#2f4a35", roughness: 1 }), normal: [0, 1, 0], scale: 30, receiveShadows: true })
  .aspect(Shape, { box: [15, 0.05, 15] }).aspect(Physics, { motion: "static" }))
const wood = Material.lit({ color: "#b5854b", roughness: 0.8 })
for (const [x, z] of [[1.5, -1], [-1.5, -1.5], [0, -3], [2.5, 1]]) {
  scene.add(Mesh.box({ material: wood, size: 0.45, position: [x, 0.23, z], castShadows: true }).aspect(Shape, {}).aspect(Physics, { mass: 0.3 }))
}
scene.camera.position = [0, 4, 6]
scene.camera.lookAt([0, 0.5, 0])

// An on-screen d-pad: while the finger is on a button the direction holds, on release it's zero.
// track() is what gives us onEnd/onCancel: onClick would only fire on release
let mx = 0, mz = 0
const key = (label: string, x: number, z: number) =>
  UIButton(UIText(label).style({ color: "#fff", fontSize: 18 }))
    .style({ bgColor: "#ffffff33", width: 48, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", $pressed: { bgColor: "#ffffff66" } })
    .onTouchStart(ev => {
      mx = x; mz = z
      ev.track({ claim: true, onEnd: () => { mx = 0; mz = 0 }, onCancel: () => { mx = 0; mz = 0 } })
    })
const pad = UIWidget(
  UIColumn(UIRow(key("↑", 0, -1)), UIRow(key("←", -1, 0), key("↓", 0, 1), key("→", 1, 0)).style({ gap: 6 })).style({ gap: 6, alignItems: "center" }),
).style({ bottom: "comfort-bottom", left: 0, right: 0, alignItems: "center" })
scene.widgets(pad)
scene.open()

// move() is a velocity for ONE frame: the fox's own aspect sends it every frame, before the physics step
class Walk extends Aspect<"walk"> {
  speed = 2.5                                          // m/s
  fox: Model | null = null
  moving = false
  updateBefore() {
    this.node.get(CharacterController)?.move(mx * this.speed, mz * this.speed)   // 0, 0 = stand still
    const moving = mx !== 0 || mz !== 0
    if (moving !== this.moving) {
      this.moving = moving
      this.fox?.anim.playLoop(moving ? "walk" : "idle", { fade: 0.2 })
    }
    if (moving && this.fox) this.fox.eulerAngles = [0, Math.atan2(mx, mz) * RAD2DEG, 0]
  }
}

// The camera chases the hero — the trick from the previous step, or she walks out of frame.
// update() is the late phase: it reads where the physics step put her this frame
class Chase extends Aspect<"chase"> {
  target: Node | null = null
  update(dt: number) {
    if (!this.target) return
    this.node.position = this.node.position.lerp(this.target.position.add([0, 3.4, 4.5]), 1 - Math.pow(0.02, dt))
    this.node.lookAt(this.target.position)
  }
}

async function main() {
  const fox = await Model.load("https://le.codes/guide-assets/fox-anim.glb")
  fox.castShadows = true
  fox.position = [0, -0.26, 0]
  fox.anim.playLoop("idle")

  // The controller lives on an empty capsule node; the fox is its child, shifted down so her paws touch the ground
  const hero = new Node()
  hero.position = [0, 0.26, 1.5]
  hero.add(fox)
  hero.aspect(Shape, { capsule: { halfHeight: 0.06, radius: 0.2 } })
    .aspect(CharacterController)
    .aspect(Walk, { fox })
  scene.add(hero)
  scene.camera.aspect(Chase, { target: hero })
}
main()
```

- **`move(x, z)` is a velocity, and it lasts one frame.** World units per second — here the d-pad's −1…1 times `speed`. A frame without a `move()` is a frame standing still, so there's nothing to switch off; that's why it's sent every frame from an aspect's `updateBefore` (before the physics step), not from the buttons. The buttons only keep `mx` / `mz` current — `onEnd` and `onCancel` zero them.
- **Per-object behavior is an aspect.** `Walk` is the fox's own per-frame logic, attached like any built-in: `.aspect(Walk, { fox })` sets its fields, and it stops with its node. The camera's `Chase` is the other half of the rule: what **feeds** the simulation goes in `updateBefore`, what **reads** its result (a camera, a follower) in `update`, after the step. See [Aspects](https://le.codes/docs/api/core/aspects.md).
- **The controller is not a rigid body.** It neither needs nor takes `Physics`. Its gravity is the world's times `gravityScale` (2 by default), a jump is `controller.velocityY = 7` (there's no built-in ground check — test `grounded` first), and `maxSlope` is the steepest walkable slope in degrees. It collides with solid bodies, and triggers don't see it — it isn't a body.
- **A separate node for the controller, the model as a child.** That keeps the capsule and the visual out of each other's way: you tune the capsule for collisions, offset the model down so the paws touch the ground, and turning the model never turns the capsule.
- **Teleporting is a `position` write.** `hero.position = [x, y, z]` moves the capsule too and drops its fall speed — that's a respawn.
- Useful reads: `controller.grounded` (are we standing on ground — for "jump only from the floor" and for picking a falling animation) and `controller.velocity` (what the last step actually did).
- The controller does push crates, but gently — it's not a battering ram. For a real hit, give the character a separate dynamic "fist" body or apply the impulse to the target yourself.

## The whole screen

A small game: the fox walks the yard on a d-pad, shoves crates, the green zone counts the ones rolled in, and a tap fires a ball from the camera. Tree trunks are obstacles now too:

```ts
// The yard with physics: the fox on a controller pushes crates into the green zone, a tap fires a ball.
const scene = new Scene({ skybox: "#1b2233" })
scene.add(Light.sun({ direction: [-1, -2, 0.7], intensity: 90000, shadowsQuality: 2 }))
const lit = (color: string, roughness = 1) => Material.lit({ color, roughness })
scene.add(Mesh.plane({ material: lit("#2f4a35"), normal: [0, 1, 0], scale: 30, receiveShadows: true })
  .aspect(Shape, { box: [15, 0.05, 15] }).aspect(Physics, { motion: "static" }))

function Tree(x: number, z: number, height = 1.6) {
  const tree = new Node()
  tree.position = [x, 0, z]
  const crown = Geometry.cylinder({ radiusTop: 0, radiusBottom: 0.55, edges: 8, smooth: false }).scale(1, height, 1).translate(0, height / 2 + 0.6, 0)
  tree.add(
    Mesh.cylinder({ material: lit("#6b4a2b"), radius: 0.12, scale: [1, 0.7, 1], position: [0, 0.35, 0], castShadows: true }),
    Mesh.from(crown, { material: lit("#3d8b4f"), castShadows: true }),
  )
  return tree.aspect(Shape, { cylinder: { halfHeight: 1, radius: 0.15 } }).aspect(Physics, { motion: "static" })   // the trunk is an obstacle
}
const wood = lit("#b5854b", 0.8)
const Crate = (x: number, y: number, z: number) =>
  Mesh.box({ material: wood, size: 0.45, position: [x, y, z], castShadows: true, name: "crate" }).aspect(Shape, {}).aspect(Physics, { mass: 0.3 })
scene.add(Tree(-3.5, -1.5, 2), Tree(3.2, -2.5, 1.6), Tree(-3, 2.8, 1.3), Tree(3.5, 2, 2.2))
scene.add(Crate(-0.5, 0.23, -1.5), Crate(0.5, 0.23, -1.5), Crate(0, 0.7, -1.5), Crate(1.8, 0.23, 0.5), Crate(-1.8, 0.23, 0.8))

// The trigger zone counts the crates inside it
const zone = Mesh.box({ material: Material.unlit({ color: "#34c759" }), size: [2, 0.02, 2], position: [0, 0.01, 3], name: "zone" })
  .aspect(Shape, { box: [1, 0.5, 1] }).aspect(Trigger)
const inside = new Set<Node>()
const score = UIText("Loading the fox…").style({ fontSize: 14, color: "#ffffff", fontWeight: 700 })
const refresh = () => { score.text = `Crates in the zone: ${inside.size} of 5` }
zone.addEventListener("enter", o => { if (o.name === "crate") { inside.add(o); refresh() } })
zone.addEventListener("exit", o => { inside.delete(o); refresh() })
scene.add(zone)

// d-pad
let mx = 0, mz = 0
const key = (label: string, x: number, z: number) =>
  UIButton(UIText(label).style({ color: "#fff", fontSize: 18 }))
    .style({ bgColor: "#ffffff33", width: 48, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", $pressed: { bgColor: "#ffffff66" } })
    .onTouchStart(ev => { mx = x; mz = z; ev.track({ claim: true, onEnd: () => { mx = 0; mz = 0 }, onCancel: () => { mx = 0; mz = 0 } }) })
const hud = UIWidget(score, UIText("Tap the screen to fire a ball").style({ fontSize: 12, color: "#c7ccd6" })).style({ top: "comfort-top", left: 16, right: 16, gap: 2 })
const pad = UIWidget(UIColumn(UIRow(key("↑", 0, -1)), UIRow(key("←", -1, 0), key("↓", 0, 1), key("→", 1, 0)).style({ gap: 6 })).style({ gap: 6, alignItems: "center" }))
  .style({ bottom: "comfort-bottom", left: 0, right: 0, alignItems: "center" })
scene.widgets(hud, pad)
scene.camera.position = [0, 4.2, 6.5]
scene.camera.lookAt([0, 0.4, 0.3])
scene.open()

// The cannon: a ball is born at the camera and gets an impulse along the tap ray
const rubber = lit("#FF4032", 0.6)
scene.addEventListener("click", ev => {
  const ray = scene.camera.getRay(ev.clientX, ev.clientY)
  const ball = Mesh.sphere({ material: rubber, radius: 0.2, position: ray.origin, castShadows: true, name: "ball" })
    .aspect(Shape, { sphere: 0.2 }).aspect(Physics, { mass: 2 })
  scene.add(ball)
  ball.physics.applyImpulse(ray.dir.normalize().scale(24))
})

// The fox walks: one frame's velocity for the controller, sent before every physics step
class Walk extends Aspect<"walk"> {
  speed = 2.5
  fox: Model | null = null
  moving = false
  updateBefore() {
    this.node.get(CharacterController)?.move(mx * this.speed, mz * this.speed)
    const moving = mx !== 0 || mz !== 0
    if (moving !== this.moving) { this.moving = moving; this.fox?.anim.playLoop(moving ? "walk" : "idle", { fade: 0.2 }) }
    if (moving && this.fox) this.fox.eulerAngles = [0, Math.atan2(mx, mz) * RAD2DEG, 0]
  }
}

// The camera softly keeps the fox in frame (the "Camera & picking" step), after the physics step
class Chase extends Aspect<"chase"> {
  target: Node | null = null
  update(dt: number) {
    if (!this.target) return
    this.node.position = this.node.position.lerp(this.target.position.add([0, 4, 5.5]), 1 - Math.pow(0.02, dt))
    this.node.lookAt(this.target.position.add([0, 0.2, 0]))
  }
}

async function main() {
  const fox = await Model.load("https://le.codes/guide-assets/fox-anim.glb")
  fox.castShadows = true; fox.position = [0, -0.26, 0]; fox.anim.playLoop("idle")
  const hero = new Node()
  hero.position = [0, 0.26, 1]
  hero.add(fox)
  hero.aspect(Shape, { capsule: { halfHeight: 0.06, radius: 0.2 } }).aspect(CharacterController).aspect(Walk, { fox })
  scene.add(hero)
  scene.camera.aspect(Chase, { target: hero })
  refresh()
}
main()
```

That's a game already: a goal, the means, and feedback. And almost none of its code is about physics — it's about what surrounds it: buttons, score, spawning. Physics takes four lines of aspects in this example, and that's how it should be.

The balls pile up: every tap leaves a new body in the world. A real game would recycle them — a pool of a dozen balls whose position is reset and velocity zeroed in turn, instead of an endless `new`.

## What you learned

- Physics is aspects: `Shape` (collision + picking) → `Physics` / `Trigger` / `CharacterController`. `Shape` always comes first.
- `motion`: `static` for floors and walls, `dynamic` for the simulation (`applyImpulse`, `velocity`), `kinematic` for bodies you drive by assigning `position`.
- Never assign `position` to a dynamic body — physics owns its transform; reading is always fine.
- `Trigger` is a sensor zone; `enter` / `exit` fire on both nodes, and a `Set` is the right place to keep the membership.
- `CharacterController` is the player capsule: `move(x, z)` is one frame's velocity, sent every frame from an aspect's `updateBefore`; `velocityY` jumps, `grounded` says when it may; a separate node for the capsule, the model as a child.
- `Physics.supported` — a host may ship without physics, and then all of this silently does nothing.
- `Physics.configure()` sets `gravity` (any time) and `maxBodies` (before the first body); `box` in `Shape` takes half-extents in world units.

Reference: [3D physics & shapes](https://le.codes/docs/api/3d/physics.md) · [Aspects](https://le.codes/docs/api/core/aspects.md) · [Node](https://le.codes/docs/api/3d/node.md) · [Ray, Plane & Noise](https://le.codes/docs/api/3d/ray-plane-noise.md).

**Next:** Taking it to AR (coming soon) — the yard moves onto a real table.
