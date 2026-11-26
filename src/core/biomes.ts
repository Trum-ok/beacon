// Названия биомов для людей (итог сессии, журнал, текст для модели). Чистый модуль без SDK —
// его читают и приложение, и сервер (`ai/journal.server.ts`). Id — из `scene/biome.ts`.

export const BIOME_NAMES: Record<string, string> = { beach: "пляж", jungle: "джунгли", meadow: "луга" }

/** Список названий по порядку, без повторов и незнакомых id: ["beach", "x", "beach"] → ["пляж"]. */
export const biomeNames = (ids: string[]): string[] => {
  const out: string[] = []
  for (const id of ids) {
    const n = BIOME_NAMES[id]
    if (n && !out.includes(n)) out.push(n)
  }
  return out
}
