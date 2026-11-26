// Стенд тропы: тот же мир, что в приложении, но дистанцию задаёт сценарий — проверить, что тропа
// не рвётся на любом километре. Не часть приложения (main.ts его не импортирует).
//   lecodes render --desktop --entry tools/trail-bench.ts --script tests/trail-bench.script.json
// Клавиши: Digit1 — 0 м, Digit2 — 500 м, Digit3 — 5 км, Digit4 — 50 км, Digit5 — 300 км, KeyW — +40 м,
// KeyO — вид сверху-сбоку на коридор (камера стенда), KeyP — обратно за героем.
import { distance } from "../src/core/state"
import { CameraRig } from "../src/scene/camera"
import { Hero } from "../src/scene/hero"
import { Trail, trailDirection, trailPoint } from "../src/scene/trail"
import { createWorld } from "../src/scene/world"

let overview = false

/** Общий план с высоты поверх камеры приложения: видно коридор, море и стыки кусков. */
class BenchCam extends System<"benchCam"> {
  static after = [CameraRig]
  update(): void {
    if (!overview) return
    const p = trailPoint(distance.value)
    const f = trailDirection(distance.value)
    const cam = this.scene.camera
    cam.position = [p.x - f.x * 30 + 28, p.y + 30, p.z - f.z * 30]
    cam.lookAt([p.x + f.x * 45, p.y, p.z + f.z * 45])
  }
}

const scene = createWorld().system(Trail).system(Hero).system(CameraRig).system(BenchCam)

const jump = (d: number): void => {
  distance.value = d
  const p = trailPoint(d)
  console.log(`[evt] bench d=${d} at ${p.x.toFixed(1)} ${p.y.toFixed(2)} ${p.z.toFixed(1)}`)
}

Input.on("keydown", (e) => {
  if (e.code === "Digit1") jump(0)
  if (e.code === "Digit2") jump(500)
  if (e.code === "Digit3") jump(5000)
  if (e.code === "Digit4") jump(50000)
  if (e.code === "Digit5") jump(300000)
  if (e.code === "KeyW") jump(distance.value + 40)
  if (e.code === "KeyO") { overview = true; console.log("[evt] bench overview") }
  if (e.code === "KeyP") { overview = false; console.log("[evt] bench follow") }
})
scene.open()
