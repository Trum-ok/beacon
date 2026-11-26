// Общие материалы мира: один `Material.lit` на цвет, общий для всех кусков (не плодить при стриминге).

const cache = new Map<string, Material>()

/** Матовый lit-материал цвета `color` (земля, листья, камни: без бликов солнца). */
export const litColor = (color: string, roughness = 0.95): Material => {
  const key = color + "/" + roughness
  let m = cache.get(key)
  if (!m) { m = Material.lit({ color, roughness }); cache.set(key, m) }
  return m
}
