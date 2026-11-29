// Трейлер «Маяк» (#103): сцены по расписанию `plan.json` (`prep.py`) — кадры самой игры (заставка, мостик,
// пролёты, клипы ночи), свой экран-объяснение, погода бок о бок 2×2, три вида записок рядом, финальная
// карточка. Звук — по событиям игры и подложка музыки. Кадры игры 844×390 — по ширине, полосы сверху и снизу.
import React, { useEffect, useState } from "react"
import { AbsoluteFill, Audio, Img, Sequence, continueRender, delayRender, interpolate, staticFile, useCurrentFrame } from "remotion"

type Base = { at: number; len: number }
type Shots = Base & { t: "shots"; frames: string[]; phone?: ([number, number] | null)[]; dim?: number }
type Explain = Base & { t: "explain"; frames: string[]; lines: string[] }
type Grid = Base & { t: "grid"; heading: string; panels: { frames: string[]; label: string; sub: string }[] }
type Notes = Base & { t: "notes"; heading: string; sub: string; cards: { src: string; crop: [number, number, number, number]; label: string }[] }
type Card = Base & { t: "card"; bg?: string }
export type Seg = Shots | Explain | Grid | Notes | Card

export interface Plan {
  fps: number
  width: number
  height: number
  segs: Seg[]
  once: { at: number; file: string; volume: number }[]
  loops: { from: number; to: number; file: string; volume: number; fade?: number }[]
  titles: { from: number; to: number; text: string; kind: "big" | "tech" }[]
}

const C = { bg: "#0a1226", paper: "#f2e8d2", amber: "#f2b84b", muted: "rgba(242,232,210,0.62)" }
const FONT = "Yanone, sans-serif"
const GW = 844
const GH = 390
/** Кадров на проявление и угасание сцены (через тёмный фон). */
const DIP = 8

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

/** 0 → 1 → 1 → 0 на отрезке [from, to] с окном `k` (короткий отрезок — окно не больше трети). */
const fade = (f: number, from: number, to: number, k = 12): number => {
  if (to - from < 2) return 1
  const w = Math.max(0.5, Math.min(k, (to - from) / 3))
  return interpolate(f, [from, from + w, to - w, to], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
}
const rise = (f: number, at: number, d = 14): number => interpolate(f, [at, at + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
const pick = (list: string[], f: number): string => list[Math.max(0, Math.min(list.length - 1, f))]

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

/** Кадр игры по ширине ролика, по центру. */
const Game: React.FC<{ src: string; w: number; h: number; dim?: number }> = ({ src, w, h, dim = 0 }) => {
  const gh = Math.round((w * GH) / GW)
  return (
    <>
      <Img src={staticFile(src)} style={{ position: "absolute", top: (h - gh) / 2, left: 0, width: w, height: gh }} />
      {dim > 0 ? <AbsoluteFill style={{ background: `rgba(6,12,32,${dim})` }} /> : null}
    </>
  )
}

const ShotsView: React.FC<{ s: Shots; f: number; w: number; h: number }> = ({ s, f, w, h }) => {
  const ph = s.phone?.[f]
  return (
    <>
      <Game src={pick(s.frames, f)} w={w} h={h} dim={s.dim} />
      {ph ? <Phone yaw={ph[0]} pitch={ph[1]} /> : null}
    </>
  )
}

/** Экран-объяснение: медленный пролёт под вуалью, строки проявляются по очереди. */
const ExplainView: React.FC<{ s: Explain; f: number; w: number; h: number }> = ({ s, f, w, h }) => {
  const step = Math.floor((s.len - 30) / s.lines.length)
  return (
    <>
      <Game src={pick(s.frames, f)} w={w} h={h} dim={0.32} />
      <AbsoluteFill style={{ background: "linear-gradient(to bottom, rgba(6,12,32,0.7), rgba(6,12,32,0.35) 45%, rgba(6,12,32,0) 62%)" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-start", paddingTop: 150, flexDirection: "column", gap: 26 }}>
        {s.lines.map((line, i) => {
          const a = rise(f, 10 + i * step, 16)
          const first = i === 0
          return (
            <div
              key={i}
              style={{
                color: first ? C.amber : C.paper, fontSize: first ? 64 : 76, fontWeight: first ? 400 : 700,
                letterSpacing: first ? 8 : 1, textAlign: "center", maxWidth: 1500, opacity: a,
                transform: `translateY(${(1 - a) * 18}px)`, textShadow: "0 3px 18px rgba(0,0,0,0.75)",
              }}
            >
              {first ? line.toUpperCase() : line}
            </div>
          )
        })}
      </AbsoluteFill>
    </>
  )
}

/** Погода бок о бок: 2×2 с одного ракурса, подпись у каждой панели. */
const GridView: React.FC<{ s: Grid; f: number; w: number; h: number }> = ({ s, f, w, h }) => {
  const gap = 16
  const pw = (w - 3 * gap) / 2
  const ph = (pw * GH) / GW
  const top = h - 2 * ph - 2 * gap
  return (
    <>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: top, display: "flex", alignItems: "center", justifyContent: "center", color: C.paper, fontSize: 64, fontWeight: 700, letterSpacing: 1 }}>
        {s.heading}
      </div>
      {s.panels.map((p, i) => {
        const x = gap + (i % 2) * (pw + gap)
        const y = top + Math.floor(i / 2) * (ph + gap)
        const a = rise(f, i * 6, 12)
        return (
          <div key={i} style={{ position: "absolute", left: x, top: y, width: pw, height: ph, overflow: "hidden", borderRadius: 10, opacity: a }}>
            <Img src={staticFile(pick(p.frames, f))} style={{ width: pw, height: ph }} />
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: ph * 0.42, background: "linear-gradient(to top, rgba(6,12,32,0.85), rgba(6,12,32,0))" }} />
            <div style={{ position: "absolute", left: 26, bottom: 16 }}>
              <div style={{ color: C.amber, fontSize: 30, letterSpacing: 6 }}>{p.label.toUpperCase()}</div>
              <div style={{ color: C.paper, fontSize: 40, fontWeight: 700 }}>{p.sub}</div>
            </div>
          </div>
        )
      })}
    </>
  )
}

/** Три вида записок рядом: вырезки из кадров рассвета, подписи под ними. */
const NotesView: React.FC<{ s: Notes; f: number; w: number; h: number }> = ({ s, f, w, h }) => {
  const n = s.cards.length
  const gap = 44
  const maxH = 620
  const cw = Math.min((w - 160 - gap * (n - 1)) / n, 560)
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <div style={{ position: "absolute", top: 54, left: 0, right: 0, textAlign: "center", opacity: rise(f, 0) }}>
        <div style={{ color: C.paper, fontSize: 70, fontWeight: 700 }}>{s.heading}</div>
        <div style={{ color: C.muted, fontSize: 40, marginTop: 6 }}>{s.sub}</div>
      </div>
      <div style={{ position: "absolute", top: 330, left: 0, right: 0, display: "flex", justifyContent: "center", gap }}>
        {s.cards.map((c, i) => {
          const [cx, cy, cwSrc, chSrc] = c.crop
          const k = Math.min(cw / cwSrc, maxH / chSrc)
          const a = rise(f, 12 + i * 12, 14)
          return (
            <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", opacity: a, transform: `translateY(${(1 - a) * 30}px) rotate(${(i - 1) * 1.6}deg)` }}>
              <div style={{ width: cwSrc * k, height: chSrc * k, overflow: "hidden", position: "relative", borderRadius: 6, boxShadow: "0 18px 50px rgba(0,0,0,0.55)" }}>
                <Img src={staticFile(c.src)} style={{ position: "absolute", left: -cx * k, top: -cy * k, width: GW * k, height: GH * k }} />
              </div>
              <div style={{ color: C.amber, fontSize: 38, letterSpacing: 5, marginTop: 26 }}>{c.label.toUpperCase()}</div>
            </div>
          )
        })}
      </div>
    </AbsoluteFill>
  )
}

/** Финал: логотип как на заставке (последний её кадр — знак МАЯК горит, маяк на мысу светит), под ним текст. */
const CardView: React.FC<{ s: Card; f: number; w: number; h: number }> = ({ s, f, w, h }) => (
  <AbsoluteFill style={{ background: C.bg, opacity: rise(f, 0, 20) }}>
    {s.bg ? <Game src={s.bg} w={w} h={h} /> : null}
    <div style={{ position: "absolute", left: 0, right: 0, top: h * 0.64, textAlign: "center", opacity: rise(f, 18, 18) }}>
      <div style={{ color: C.amber, fontSize: 46, letterSpacing: 10 }}>НОЧЬ У ЗАЛИВА</div>
      <div style={{ color: C.paper, fontSize: 48, marginTop: 22, textShadow: "0 3px 18px rgba(0,0,0,0.75)" }}>Наклоняй телефон — луч пойдёт следом</div>
      <div style={{ color: C.muted, fontSize: 34, marginTop: 18 }}>Сделано на LeCodes · в LeStore</div>
    </div>
  </AbsoluteFill>
)

const SegView: React.FC<{ s: Seg; f: number; w: number; h: number }> = ({ s, f, w, h }) => {
  switch (s.t) {
    case "shots":
      return <ShotsView s={s} f={f} w={w} h={h} />
    case "explain":
      return <ExplainView s={s} f={f} w={w} h={h} />
    case "grid":
      return <GridView s={s} f={f} w={w} h={h} />
    case "notes":
      return <NotesView s={s} f={f} w={w} h={h} />
    case "card":
      return <CardView s={s} f={f} w={w} h={h} />
  }
}

export const Mayak: React.FC<Plan> = (p) => {
  useFont()
  const f = useCurrentFrame()
  const s = p.segs.find((x) => f >= x.at && f < x.at + x.len)
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: FONT }}>
      {s ? (
        <AbsoluteFill style={{ opacity: s.t === "card" ? 1 : fade(f, s.at, s.at + s.len, DIP) }}>
          <SegView s={s} f={f - s.at} w={p.width} h={p.height} />
        </AbsoluteFill>
      ) : null}
      {p.titles.map((t, i) =>
        f >= t.from && f < t.to ? (
          t.kind === "big" ? (
            <div
              key={i}
              style={{
                position: "absolute", top: 166, left: 0, right: 0, textAlign: "center", color: C.paper, fontSize: 78,
                fontWeight: 700, letterSpacing: 2, opacity: fade(f, t.from, t.to), textShadow: "0 3px 18px rgba(0,0,0,0.75)",
              }}
            >
              {t.text}
            </div>
          ) : (
            <div
              key={i}
              style={{ position: "absolute", bottom: 30, left: 0, right: 0, textAlign: "center", color: C.paper, fontSize: 44, letterSpacing: 1, opacity: fade(f, t.from, t.to) }}
            >
              {t.text}
            </div>
          )
        ) : null,
      )}
      {p.loops.map((l, i) => (
        <Sequence key={"l" + i} from={l.from} durationInFrames={Math.max(1, l.to - l.from)}>
          <Audio src={staticFile(l.file)} loop volume={(t) => l.volume * fade(t, 0, l.to - l.from, l.fade ?? 20)} />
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
