// Общие форматтеры чисел UI. Один формат везде — HUD, онбординг, журнал.

/**
 * Километры по-русски, с запятой: «0,00 км», «3,25 км», «12,4 км», «215 км».
 * Знаков после запятой меньше с ростом числа — ширина подписи почти не меняется.
 */
export const formatKm = (meters: number): string => {
  const km = Math.max(0, meters) / 1000
  const digits = km < 10 ? 2 : km < 100 ? 1 : 0
  return km.toFixed(digits).replace(".", ",") + " км"
}

/**
 * Путь для подписи: до километра — целые метры («0 м», «40 м», «999 м»), дальше — `formatKm`
 * («1,00 км», «1,24 км»). На ×1 метры меняются каждую секунду — видно, что путь идёт.
 */
export const formatDistance = (meters: number): string => {
  const m = Math.round(Math.max(0, meters))
  return m < 1000 ? `${m} м` : formatKm(meters)
}
