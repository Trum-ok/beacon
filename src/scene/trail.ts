// Тропа. Заглушка: прямая вдоль −Z по ровной земле. Сплайн по сиду, куски впереди/сзади,
// биомы — #16; сигнатуры ниже сохранять, ими пользуются герой и камера.
// Геометрия тропы — чистые функции (сид + дистанция → точка), без состояния: один сид — та же тропа.
import { distance, seed } from "../core/state"

/** Точка на оси тропы на дистанции `d` метров от старта (мировые координаты, y = высота земли). */
export const trailPoint = (d: number): Vec3 => {
  void seed.value // заглушка не зависит от сида; сплайн (#16) — зависит
  const x = 0
  const z = -d
  return new Vec3(x, groundHeight(x, z), z)
}

/** Единичное направление тропы (куда идёт герой) на дистанции `d`, в плоскости XZ. */
export const trailDirection = (_d: number): Vec3 => new Vec3(0, 0, -1)

/** Высота земли в точке (x, z) — для героя, камеры, декора. */
export const groundHeight = (_x: number, _z: number): number => 0

/** Ширина утоптанной части тропы, м. */
export const TRAIL_WIDTH = 1.6

/** Визуал тропы: куски вокруг текущей дистанции героя. Заглушка — одна полоса, едет за героем. */
export class Trail extends System<"trail"> {
  private strip!: Mesh
  private readonly length = 120 // м видимой тропы

  onAttach(): void {
    this.strip = Mesh.box({
      name: "trail",
      size: [TRAIL_WIDTH, 0.02, this.length],
      material: Material.lit({ color: "#d8c08a", roughness: 1 }),
      receiveShadows: true,
    })
    this.scene.add(this.strip)
  }

  update(): void {
    const p = trailPoint(distance.value + this.length / 2 - 20) // 20 м сзади, остальное впереди
    this.strip.position = [p.x, p.y + 0.01, p.z]
  }
}
