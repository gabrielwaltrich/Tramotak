import { useState } from 'react'
import { hueColor, type HighlightColor } from '@shared/pdf'

const HUES = [0, 60, 120, 180, 240, 300, 360]

/** Qualquer cor para o grifo: arraste a cor e a claridade. */
export function ColorPicker({ onPick }: { onPick: (color: HighlightColor) => void }) {
  const [hue, setHue] = useState(30)
  const [light, setLight] = useState(55)
  const color = hueColor(hue, light)
  const slider = 'h-3 w-full cursor-pointer appearance-none rounded-full [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-black/40'

  return (
    <div className="flex w-64 items-center gap-2 px-1 pt-2">
      <div className="flex-1 space-y-2">
        <input
          type="range"
          min={0}
          max={360}
          value={hue}
          onChange={(e) => setHue(Number(e.target.value))}
          aria-label="Cor"
          className={slider}
          style={{ background: `linear-gradient(to right, ${HUES.map((h) => hueColor(h, light)).join(', ')})` }}
        />
        <input
          type="range"
          min={25}
          max={80}
          value={light}
          onChange={(e) => setLight(Number(e.target.value))}
          aria-label="Claridade"
          className={slider}
          style={{ background: `linear-gradient(to right, ${hueColor(hue, 25)}, ${hueColor(hue, 55)}, ${hueColor(hue, 80)})` }}
        />
      </div>
      <button type="button" onClick={() => onPick(color)} aria-label="Usar esta cor" title="Usar esta cor" className="size-9 shrink-0 rounded-full border-2 border-text" style={{ background: color }} />
    </div>
  )
}
