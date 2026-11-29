// Ролик «Маяк» (#103): кадр ролика → снимок игры по расписанию `plan.json` (`prep.py`), звук по событиям
// игры, титры, вставка телефона с наклоном, финальная карточка. Кадры игры 844×390 — по центру, полосы сверху
// и снизу.
import React, { useEffect, useState } from "react"
import { AbsoluteFill, Audio, Img, Sequence, continueRender, delayRender, interpolate, staticFile, useCurrentFrame } from "remotion"

export interface Plan {
  fps: number
  width: number
  height: number
  /** Высота кадра игры в ролике (полосы — остальное). */
  gameH: number
  /** Кадров финальной карточки после игры. */
  card: number
  frames: { src: string; phone?: [number, number] }[]
  once: { at: number; file: string; volume: number }[]
  loops: { from: number; to: number; file: string; volume: number }[]
  titles: { from: number; to: number; text: string; kind: "big" | "tech" }[]
}

const C = { bg: "#0a1226", paper: "#f2e8d2", amber: "#f2b84b", muted: "rgba(242,232,210,0.62)" }
const FONT = "Yanone, sans-serif"

/** Шрифт проекта до первого кадра. */
const useFont = (): void => {
  const [handle] = useState(() => delayRender("font"))
  useEffect(() => {
    const faces = [400, 700].map((w) => new FontFace("Yanone", `url(${staticFile(`fonts/yanone-${w}.ttf`)})`, { weight: String(w) }))
    Promise.all(faces.map((f) => f.load()))
      .then((fs) => fs.forEach((f) => document.fonts.add(f)))
      .finally(() => continueRender(handle))
  }, [handle])
}

const fade = (f: number, from: number, to: number, k = 12): number => {
  // короткий отрезок: окно затухания не больше трети длины (inputRange должен строго расти)
  const w = Math.max(0.5, Math.min(k, (to - from) / 3))
  if (to - from < 2) return 1
  return interpolate(f, [from, from + w, to - w, to], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
}

/** Телефон в руках: силуэт в альбомной ориентации, наклон — как у игрока в сценарии. */
const Phone: React.FC<{ yaw: number; pitch: number }> = ({ yaw, pitch }) => (
  <div style={{ position: "absolute", left: 56, bottom: 150, perspective: 600 }}>
    <div
      style={{
        width: 190, height: 98, borderRadius: 18, border: `5px solid ${C.paper}`, background: "rgba(10,18,38,0.82)",
        transform: `rotateY(${-yaw * 1.6}deg) rotateX(${pitch * 1.6}deg)`, display: "flex", alignItems: "center",
        justifyContent: "center", boxShadow: "0 8px 30px rgba(0,0,0,0.45)",
      }}
    >
      <div style={{ width: 20, height: 20, borderRadius: 10, background: C.amber, boxShadow: `0 0 24px ${C.amber}` }} />
    </div>
  </div>
)

const Card: React.FC<{ f: number }> = ({ f }) => {
  const a = interpolate(f, [0, 20], [0, 1], { extrapolateRight: "clamp" })
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: "center", justifyContent: "center", opacity: a, fontFamily: FONT }}>
      <div style={{ color: C.paper, fontSize: 200, fontWeight: 700, letterSpacing: 18 }}>МАЯК</div>
      <div style={{ color: C.amber, fontSize: 46, letterSpacing: 10, marginTop: -10 }}>НОЧЬ У ЗАЛИВА</div>
      <div style={{ color: C.paper, fontSize: 44, marginTop: 60 }}>Наклоняй телефон — луч пойдёт следом</div>
      <div style={{ color: C.muted, fontSize: 34, marginTop: 28 }}>Сделано на LeCodes · в LeStore</div>
    </AbsoluteFill>
  )
}

export const Mayak: React.FC<Plan> = (props) => {
  useFont()
  const p = props
  const f = useCurrentFrame()
  const shot = p.frames[Math.min(f, p.frames.length - 1)]
  const top = (p.height - p.gameH) / 2
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: FONT }}>
      {f < p.frames.length ? (
        <>
          <Img src={staticFile(shot.src)} style={{ position: "absolute", top, left: 0, width: p.width, height: p.gameH }} />
          {shot.phone ? <Phone yaw={shot.phone[0]} pitch={shot.phone[1]} /> : null}
        </>
      ) : (
        <Card f={f - p.frames.length} />
      )}
      {p.titles.map((t, i) =>
        f >= t.from && f < t.to ? (
          t.kind === "big" ? (
            <div
              key={i}
              style={{
                position: "absolute", top: top + 70, left: 0, right: 0, textAlign: "center", color: C.paper, fontSize: 78,
                fontWeight: 700, letterSpacing: 2, opacity: fade(f, t.from, t.to), textShadow: "0 3px 18px rgba(0,0,0,0.75)",
              }}
            >
              {t.text}
            </div>
          ) : (
            <div
              key={i}
              style={{ position: "absolute", bottom: 26, right: 48, color: C.muted, fontSize: 36, letterSpacing: 1, opacity: fade(f, t.from, t.to) }}
            >
              {t.text}
            </div>
          )
        ) : null,
      )}
      {p.loops.map((l, i) => (
        <Sequence key={"l" + i} from={l.from} durationInFrames={Math.max(1, l.to - l.from)}>
          <Audio src={staticFile(l.file)} loop volume={(t) => l.volume * fade(t, 0, l.to - l.from, 20)} />
        </Sequence>
      ))}
      {p.once.map((o, i) => (
        <Sequence key={"o" + i} from={o.at}>
          <Audio src={staticFile(o.file)} volume={o.volume} />
        </Sequence>
      ))}
    </AbsoluteFill>
  )
}
