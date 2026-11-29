// Трейлер «Маяк» (#103): сцены по расписанию `plan.json` (`prep.py`) — кадры самой игры (заставка, мостик,
// пролёты, клипы ночи), свой экран-объяснение, погода бок о бок 2×2, три вида записок рядом, финальная
// карточка. Звук — по событиям игры и подложка музыки. Кадры игры 844×390 — по ширине, полосы сверху и снизу.
import React, { useEffect, useState } from "react"
import { AbsoluteFill, Audio, Img, Sequence, continueRender, delayRender, interpolate, interpolateColors, staticFile, useCurrentFrame } from "remotion"

type Base = { at: number; len: number }
type Aim = [number, number] | null
type Crop = [number, number, number, number]
type Shots = Base & {
  t: "shots"
  frames: string[]
  /** Плавный стык: поверх кадра — другой кадр с прозрачностью. */
  mix?: ([string, number] | null)[]
  /** Наклон телефона на кадр: [yaw, pitch] в градусах от позы старта. */
  phone?: Aim[]
  /** Во сколько раз телефон на иллюстрации наклоняется сильнее игрового наклона. */
  gain?: number
  /** Касания рукояти на кадр: последние точки жеста в пикселях игры 844×390. */
  touch?: ([number, number][] | null)[]
  dim?: number
}
type Explain = Base & { t: "explain"; frames: string[]; lines: string[]; logo?: { src: string; crop: Crop }; phone?: Aim[] }
type Grid = Base & { t: "grid"; heading: string; panels: { frames: string[]; label: string; sub: string }[] }
type Notes = Base & { t: "notes"; heading: string; sub: string; bg?: string; cards: { src: string; crop: Crop; label: string }[] }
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

/** Прицел из наклона (как в игре, TILT: yaw ≈ 25·u, pitch ≈ 15·v), зажатый в −1…1. */
const aimUV = (yaw: number, pitch: number): [number, number] => [
  Math.max(-1, Math.min(1, yaw / 25)),
  Math.max(-1, Math.min(1, pitch / 15)),
]

/** Наклон на кадр `f` из списка (пропуски — ближайший прошлый). */
const aimAt = (list: Aim[] | undefined, f: number): Aim => {
  if (!list) return null
  for (let i = Math.max(0, Math.min(list.length - 1, f)); i >= 0; i--) if (list[i]) return list[i]
  return null
}

/**
 * Телефон в руках: крупная векторная иллюстрация в углу кадра. Влево-вправо — телефон поворачивают, как
 * фонарик, вокруг отвеса (как в игре с #189: курс `headingOf(attitude)`); к горизонту — телефон
 * выпрямляют, к себе — кладут плашмя. На экране — маленький залив, пятно луча идёт за прицелом. Дуги-стрелки
 * подсвечиваются по направлению движения.
 */
const ARC_DIM = "#8a6d3a" // янтарь C.amber на 55 % поверх тёмного фона, но непрозрачный
const ARC_LIT = "#ffd27a"

/** Наконечник-галочка с остриём в (x, y), смотрит по направлению (dx, dy). */
const head = (x: number, y: number, dx: number, dy: number, s = 20): string => {
  const l = Math.hypot(dx, dy) || 1
  const ux = dx / l
  const uy = dy / l
  const tx = x + ux * 6
  const ty = y + uy * 6
  const bx = tx - ux * s
  const by = ty - uy * s
  const nx = -uy * s * 0.75
  const ny = ux * s * 0.75
  return `M ${bx + nx} ${by + ny} L ${tx} ${ty} L ${bx - nx} ${by - ny}`
}

const PhoneDemo: React.FC<{ yaw: number; pitch: number; dyaw: number; dpitch: number; f: number; h: number; gain?: number }> = ({ yaw, pitch, dyaw, dpitch, f, h, gain = 1 }) => {
  const [u, v] = aimUV(yaw, pitch)
  const W = 420
  const H = 230
  // экран телефона в SVG: x 70…350, y 45…185
  const sx0 = 92
  const sx1 = 328
  const sy0 = 52
  const sy1 = 178
  const hz = sy0 + (sy1 - sy0) * 0.3
  const spotX = (sx0 + sx1) / 2 + u * (sx1 - sx0) * 0.42
  const spotY = sy1 - 14 - ((v + 0.6) / 1.6) * (sy1 - 14 - hz - 8)
  const lampX = (sx0 + sx1) / 2
  const lampY = sy1 - 4
  const a = rise(f, 0, 14)
  // стрелка зажигается плавно: ниже 0,03°/кадр — тусклая, к 0,15°/кадр — полная (smoothstep)
  const lit = (s: number) => {
    const t = Math.min(1, Math.max(0, (s - 0.03) / 0.12))
    return t * t * (3 - 2 * t)
  }
  const left = lit(-dyaw)
  const right = lit(dyaw)
  const up = lit(dpitch)
  const down = lit(-dpitch)
  // Дуги и стрелки — непрозрачные цвета (тусклый янтарь → яркий), без opacity: на стыке дуги и наконечника
  // прозрачности не складываются.
  const arrow = (k: number) => interpolateColors(k, [0, 1], [ARC_DIM, ARC_LIT])
  // Верхняя дуга — поворот вокруг отвеса: верх плоского эллипса (вид чуть сверху), от 158° до 22°;
  // наконечники — по касательной на концах (разность с точкой на 8° внутрь).
  const cx = 50 + W / 2
  const ell = (deg: number): [number, number] => {
    const t = (deg * Math.PI) / 180
    return [cx + 210 * Math.cos(t), 74 - 40 * Math.sin(t)]
  }
  const [lx, ly] = ell(158)
  const [rx, ry] = ell(22)
  const [lx1, ly1] = ell(150)
  const [rx1, ry1] = ell(30)
  return (
    <div style={{ position: "absolute", left: 40, bottom: (h - (1920 * GH) / GW) / 2 + 24, width: W + 120, opacity: a }}>
      {/* дуга поворота над телефоном */}
      <svg width={W + 120} height={90} viewBox={`0 0 ${W + 120} 90`} style={{ display: "block", overflow: "visible" }}>
        <path d={`M ${lx} ${ly} A 210 40 0 0 1 ${rx} ${ry}`} fill="none" stroke={ARC_DIM} strokeWidth={6} strokeLinecap="round" />
        <path d={head(lx, ly, lx - lx1, ly - ly1)} fill="none" stroke={arrow(left)} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
        <path d={head(rx, ry, rx - rx1, ry - ry1)} fill="none" stroke={arrow(right)} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div style={{ position: "relative", width: W + 120, height: H, perspective: 900 }}>
        <div
          style={{
            position: "absolute", left: 50, top: 0, width: W, height: H, transformOrigin: "50% 60%",
            transform: `translateX(${yaw * 1.6 * gain}px) rotateY(${yaw * 1.5 * gain}deg) rotateX(${16 - pitch * 1.8 * gain}deg)`,
          }}
        >
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ overflow: "visible", filter: "drop-shadow(0 14px 26px rgba(0,0,0,0.55))" }}>
            <defs>
              <linearGradient id="pd-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#13234f" />
                <stop offset="0.3" stopColor="#3a5794" />
                <stop offset="0.32" stopColor="#1d3367" />
                <stop offset="1" stopColor="#0c1838" />
              </linearGradient>
              <radialGradient id="pd-spot">
                <stop offset="0" stopColor="#fff1c8" stopOpacity="1" />
                <stop offset="0.45" stopColor={C.amber} stopOpacity="0.75" />
                <stop offset="1" stopColor={C.amber} stopOpacity="0" />
              </radialGradient>
              <linearGradient id="pd-beam" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0" stopColor="#ffe3a0" stopOpacity="0.85" />
                <stop offset="1" stopColor={C.amber} stopOpacity="0.25" />
              </linearGradient>
              <clipPath id="pd-screen">
                <rect x={sx0} y={sy0} width={sx1 - sx0} height={sy1 - sy0} rx={10} />
              </clipPath>
            </defs>
            {/* корпус */}
            <rect x={70} y={38} width={280} height={154} rx={26} fill="#0d1530" stroke="#2c3e74" strokeWidth={4} />
            <rect x={74} y={42} width={272} height={146} rx={23} fill="none" stroke={C.amber} strokeWidth={2} opacity={0.5} />
            {/* экран: маленький залив и луч */}
            <g clipPath="url(#pd-screen)">
              <rect x={sx0} y={sy0} width={sx1 - sx0} height={sy1 - sy0} fill="url(#pd-sky)" />
              <path d={`M ${sx0} ${hz + 18} q 20 -6 40 0 t 40 0 t 40 0 t 40 0 t 40 0 t 40 0`} fill="none" stroke="#5d7fc4" strokeWidth={1.5} opacity={0.6} />
              <path d={`M ${sx0} ${hz + 50} q 20 -6 40 0 t 40 0 t 40 0 t 40 0 t 40 0 t 40 0`} fill="none" stroke="#5d7fc4" strokeWidth={1.5} opacity={0.45} />
              <polygon points={`${lampX - 6},${lampY} ${lampX + 6},${lampY} ${spotX + 24},${spotY} ${spotX - 24},${spotY}`} fill="url(#pd-beam)" />
              <ellipse cx={spotX} cy={spotY} rx={44} ry={16} fill="url(#pd-spot)" />
              <circle cx={lampX} cy={lampY} r={6} fill="#fff1c8" />
            </g>
            {/* руки: ладони держат телефон за края, большие пальцы на рамке */}
            <g>
              <path d="M 18 230 C 10 170 30 120 66 104 C 86 96 96 112 92 132 L 84 192 C 82 214 70 230 58 236 Z" fill="#1c2a55" />
              <path d="M 40 150 C 44 110 64 86 86 80 C 104 76 112 92 106 108 L 96 150 C 92 170 70 182 52 176 C 42 172 38 162 40 150 Z" fill="#e7b48a" />
              <path d="M 86 84 C 100 78 118 84 116 98 C 114 108 104 112 94 110 Z" fill="#f0c39c" />
              <path d="M 402 230 C 410 170 390 120 354 104 C 334 96 324 112 328 132 L 336 192 C 338 214 350 230 362 236 Z" fill="#1c2a55" />
              <path d="M 380 150 C 376 110 356 86 334 80 C 316 76 308 92 314 108 L 324 150 C 328 170 350 182 368 176 C 378 172 382 162 380 150 Z" fill="#e7b48a" />
              <path d="M 334 84 C 320 78 302 84 304 98 C 306 108 316 112 326 110 Z" fill="#f0c39c" />
            </g>
          </svg>
        </div>
        {/* дуга «к себе / от себя» справа */}
        <svg width={60} height={H} viewBox={`0 0 60 ${H}`} style={{ position: "absolute", right: -16, top: 0, overflow: "visible" }}>
          <path d={`M 18 40 Q 56 ${H / 2} 18 ${H - 40}`} fill="none" stroke={ARC_DIM} strokeWidth={6} strokeLinecap="round" />
          <path d={head(18, 40, 18 - 56, 40 - H / 2)} fill="none" stroke={arrow(up)} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
          <path d={head(18, H - 40, 18 - 56, H / 2 - 40)} fill="none" stroke={arrow(down)} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div style={{ position: "relative", zIndex: 2, marginTop: 26, textAlign: "center", color: C.paper, fontSize: 44, fontWeight: 700, letterSpacing: 1, textShadow: "0 3px 14px rgba(0,0,0,0.8)" }}>
        поворачивай — <span style={{ color: C.amber }}>луч следом</span>
      </div>
    </div>
  )
}

/** Телефон по списку наклонов сегмента: скорость — по разнице с кадром 6 назад. */
const PhoneFor: React.FC<{ list?: Aim[]; f: number; h: number; gain?: number }> = ({ list, f, h, gain = 1 }) => {
  const a = aimAt(list, f)
  if (!a) return null
  // скорость — по окну ±8 кадров (°/кадр), не по соседним: на мелкой дрожи стрелки не мигают
  const b = aimAt(list, f - 8) ?? a
  const c = aimAt(list, f + 8) ?? a
  return <PhoneDemo yaw={a[0]} pitch={a[1]} dyaw={(c[0] - b[0]) / 16} dpitch={(c[1] - b[1]) / 16} f={f} h={h} gain={gain} />
}

/** Касание рукояти: след жеста и палец на последней точке (пиксели игры → кадр ролика). */
const Touch: React.FC<{ pts: [number, number][]; w: number; h: number }> = ({ pts, w, h }) => {
  const k = w / GW
  const top = (h - GH * k) / 2
  const p = pts.map(([x, y]) => [x * k, top + y * k] as const)
  const [lx, ly] = p[p.length - 1]
  return (
    <svg width={w} height={h} style={{ position: "absolute", left: 0, top: 0 }}>
      {p.length > 1 ? (
        <polyline points={p.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={C.amber} strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" opacity={0.5} />
      ) : null}
      <circle cx={lx} cy={ly} r={46} fill="none" stroke={C.paper} strokeWidth={5} opacity={0.7} />
      <circle cx={lx} cy={ly} r={22} fill={C.paper} opacity={0.85} />
      {/* палец снизу к точке касания */}
      <path d={`M ${lx - 26} ${ly + 150} L ${lx - 24} ${ly + 18} C ${lx - 24} ${ly - 14} ${lx + 24} ${ly - 14} ${lx + 24} ${ly + 18} L ${lx + 26} ${ly + 150} Z`} fill="#e7b48a" stroke="#b8805a" strokeWidth={3} />
      <path d={`M ${lx - 13} ${ly + 4} C ${lx - 13} ${ly - 6} ${lx + 13} ${ly - 6} ${lx + 13} ${ly + 4} L ${lx + 12} ${ly + 22} L ${lx - 12} ${ly + 22} Z`} fill="#f6d6b8" />
    </svg>
  )
}

/** Знак «МАЯК» с заставки: вырезка из её последнего кадра, края растворены маской. */
const Logo: React.FC<{ src: string; crop: Crop; scale: number }> = ({ src, crop, scale }) => {
  const [cx, cy, cw, ch] = crop
  const mask = "radial-gradient(ellipse 50% 50% at 50% 50%, black 52%, transparent 100%)"
  return (
    <div style={{ width: cw * scale, height: ch * scale, overflow: "hidden", position: "relative", WebkitMaskImage: mask, maskImage: mask }}>
      <Img src={staticFile(src)} style={{ position: "absolute", left: -cx * scale, top: -cy * scale, width: GW * scale, height: GH * scale }} />
    </div>
  )
}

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
  const m = s.mix?.[f]
  const t = s.touch?.[f]
  return (
    <>
      <Game src={pick(s.frames, f)} w={w} h={h} dim={s.dim} />
      {m ? (
        <AbsoluteFill style={{ opacity: m[1] }}>
          <Game src={m[0]} w={w} h={h} dim={s.dim} />
        </AbsoluteFill>
      ) : null}
      {s.phone ? <PhoneFor list={s.phone} f={f} h={h} gain={"gain" in s ? s.gain : 1} /> : null}
      {t && t.length ? <Touch pts={t} w={w} h={h} /> : null}
    </>
  )
}

/** Экран-объяснение: медленный пролёт под вуалью, знак сверху, строки проявляются по очереди, телефон в углу. */
const ExplainView: React.FC<{ s: Explain; f: number; w: number; h: number }> = ({ s, f, w, h }) => {
  const step = Math.floor((s.len - 40) / s.lines.length)
  const la = rise(f, 0, 18)
  return (
    <>
      <Game src={pick(s.frames, f)} w={w} h={h} dim={0.32} />
      <AbsoluteFill style={{ background: "linear-gradient(to bottom, rgba(6,12,32,0.75), rgba(6,12,32,0.4) 50%, rgba(6,12,32,0) 68%)" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "flex-start", paddingTop: 40, flexDirection: "column", gap: 20 }}>
        {s.logo ? (
          <div style={{ opacity: la, transform: `scale(${0.94 + 0.06 * la})`, marginBottom: 6 }}>
            <Logo src={s.logo.src} crop={s.logo.crop} scale={1.45} />
          </div>
        ) : null}
        {s.lines.map((line, i) => {
          const a = rise(f, 16 + i * step, 16)
          return (
            <div
              key={i}
              style={{
                color: C.paper, fontSize: 72, fontWeight: 700, letterSpacing: 1, textAlign: "center", maxWidth: 1500,
                opacity: a, transform: `translateY(${(1 - a) * 18}px)`, textShadow: "0 3px 18px rgba(0,0,0,0.75)",
              }}
            >
              {line}
            </div>
          )
        })}
      </AbsoluteFill>
      {s.phone ? <PhoneFor list={s.phone} f={f} h={h} gain={"gain" in s ? s.gain : 1} /> : null}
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
      {s.bg ? (
        <>
          {/* утро в игре — фоном: по высоте ролика, размыто и чуть притушено */}
          <Img
            src={staticFile(s.bg)}
            style={{ position: "absolute", top: 0, left: (w - (h * GW) / GH) / 2, height: h, width: (h * GW) / GH, filter: "blur(16px) saturate(1.1)", transform: `scale(${1.08 + f * 0.0002})` }}
          />
          <AbsoluteFill style={{ background: "linear-gradient(to bottom, rgba(6,12,32,0.55), rgba(6,12,32,0.34) 45%, rgba(6,12,32,0.45))" }} />
        </>
      ) : null}
      <div style={{ position: "absolute", top: 54, left: 0, right: 0, textAlign: "center", opacity: rise(f, 0), textShadow: "0 3px 18px rgba(0,0,0,0.6)" }}>
        <div style={{ color: C.paper, fontSize: 70, fontWeight: 700 }}>{s.heading}</div>
        <div style={{ color: C.paper, opacity: 0.8, fontSize: 40, marginTop: 6 }}>{s.sub}</div>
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
              <div style={{ color: C.amber, fontSize: 38, letterSpacing: 5, marginTop: 26, textShadow: "0 2px 12px rgba(6,12,32,0.9)" }}>{c.label.toUpperCase()}</div>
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
      <div style={{ color: C.paper, fontSize: 64, fontWeight: 700, letterSpacing: 2, textShadow: "0 3px 18px rgba(0,0,0,0.75)" }}>Посвети им домой</div>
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
