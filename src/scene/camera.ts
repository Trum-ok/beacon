// Камера. Заглушка: держится сзади-сбоку от героя и смотрит на него.
// Камера-режиссёр (смена планов), осмотр на привале наклоном/свайпом — отдельные задачи, здесь.
import { Hero } from "./hero"

const BACK = 6 // м за героем
const SIDE = 2.5 // м вбок
const UP = 3 // м над землёй у героя

export class CameraRig extends System<"cameraRig"> {
  static after = [Hero]

  update(): void {
    const hero = this.scene.get(Hero)
    if (!hero) return
    const p = hero.position
    const f = hero.heading
    const cam = this.scene.camera
    cam.position = [p.x - f.x * BACK - f.z * SIDE, p.y + UP, p.z - f.z * BACK + f.x * SIDE]
    cam.lookAt([p.x + f.x * 4, p.y + 0.8, p.z + f.z * 4])
  }
}
