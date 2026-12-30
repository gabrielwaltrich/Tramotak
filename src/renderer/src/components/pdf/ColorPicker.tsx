import { useState } from 'react'
import { hueColor, type HighlightColor } from '@shared/pdf'

const HUES = [0, 60, 120, 180, 240, 300, 360]

/** "#F80", "ff8800" → `#ff8800`; `null` se não for um código de cor. */
function parseHex(value: string): `#${string}` | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())
  if (!m) return null
  const code = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return `#${code.toLowerCase()}`
}

/** Qualquer cor para o grifo: arraste a cor e a claridade. */
export function ColorPicker({ onPick }: { onPick: (color: HighlightColor) => void }) {
  const [hue, setHue] = useState(30)
  const [light, setLight] = useState(55)
  /** Código digitado; `null` = vale a cor dos controles de arrastar. */
  const [hex, setHex] = useState<string | null>(null)
  const typed = hex === null ? null : parseHex(hex)
  const color = typed ?? hueColor(hue, light)
  const usable = hex === null || typed !== null
  const slider = 'h-3 w-full cursor-pointer appearance-none rounded-full [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-black/40'

  return (
    <div className="flex w-64 items-center gap-2 px-1 pt-2">
      <div className="flex-1 space-y-2">
        <input
          type="range"
          min={0}
          max={360}
          value={hue}
          onChange={(e) => {
            setHue(Number(e.target.value))
            setHex(null)
          }}
          aria-label="Cor"
          className={slider}
          style={{ background: `linear-gradient(to right, ${HUES.map((h) => hueColor(h, light)).join(', ')})` }}
        />
        <input
          type="range"
          min={25}
          max={80}
          value={light}
          onChange={(e) => {
            setLight(Number(e.target.value))
            setHex(null)
          }}
          aria-label="Claridade"
          className={slider}
          style={{ background: `linear-gradient(to right, ${hueColor(hue, 25)}, ${hueColor(hue, 55)}, ${hueColor(hue, 80)})` }}
        />
        <label className="flex items-center gap-2 text-xs text-muted">
          Hex
          <input
            value={hex ?? color}
            onChange={(e) => setHex(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && usable) onPick(color)
            }}
            aria-label="Código hex da cor"
            aria-invalid={!usable}
            placeholder="#ff8800"
            maxLength={7}
            spellCheck={false}
            className={`w-24 rounded-md border bg-bg px-2 py-1 font-mono text-text ${usable ? 'border-border' : 'border-red-400'}`}
          />
        </label>
      </div>
      <button type="button" disabled={!usable} onClick={() => onPick(color)} aria-label="Usar esta cor" title="Usar esta cor" className="flex shrink-0 flex-col items-center gap-1 text-xs text-muted hover:text-text">
        <span className="size-9 rounded-full border-2 border-text" style={{ background: color }} />
        Usar
      </button>
    </div>
  )
}
