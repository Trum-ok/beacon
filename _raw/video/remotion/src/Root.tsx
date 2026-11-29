import React from "react"
import { Composition } from "remotion"
import plan from "./plan.json"
import { Mayak, type Plan } from "./Mayak"

const p = plan as Plan

export const Root: React.FC = () => (
  <Composition id="Mayak" component={Mayak} durationInFrames={p.frames.length + p.card} fps={p.fps} width={p.width} height={p.height} defaultProps={p} />
)
