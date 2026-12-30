import { useState } from 'react'
import { checkDictation } from '@shared/readAlong'
import { Button } from '../Button'

/**
 * Correção do ditado enquanto se escreve: as palavras acertadas aparecem, as outras ficam escondidas até a pessoa
 * ouvir de novo e escrever, ou pedir para revelar. Trocar de frase ou trecho recria o componente (`key`).
 */
export function DictationResult({ expected, typed }: { expected: string; typed: string }) {
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(new Set())
  const { words, percent } = checkDictation(expected, typed)
  const found = words.filter((w) => w.ok).length
  const hidden = words.some((w, i) => !w.ok && !revealed.has(i))

  return (
    <div className="space-y-2">
      <p className="text-sm leading-loose select-text" role="status">
        <span className="mr-2 font-medium">{percent}%</span>
        <span className="mr-2 text-xs text-muted">
          {found} de {words.length} palavras
        </span>
        {words.map((w, i) =>
          w.ok || revealed.has(i) ? (
            <span key={i} className={w.ok ? 'text-green-400' : 'text-amber-400'}>
              {w.text}{' '}
            </span>
          ) : (
            <span key={i}>
              <button
                type="button"
                onClick={() => setRevealed(new Set(revealed).add(i))}
                aria-label={`Revelar palavra ${i + 1}`}
                title="Revelar esta palavra"
                className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text"
              >
                •••
              </button>{' '}
            </span>
          )
        )}
      </p>
      {hidden && (
        <Button type="button" onClick={() => setRevealed(new Set(words.keys()))}>
          Revelar todas
        </Button>
      )}
    </div>
  )
}
