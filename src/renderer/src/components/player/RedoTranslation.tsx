import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AI_PROVIDER_IDS, AI_PROVIDERS, type AiProvider } from '@shared/ai'
import { queryKeys } from '../../lib/api'
import { aiKeysQuery } from '../ai/AiSettings'
import { Button } from '../Button'

/** O que esperar de cada IA ao traduzir uma aula. */
const HINT: Record<AiProvider, string> = {
  gemini: 'Recomendado para começar: tem plano gratuito (com limite de uso).',
  anthropic: 'Serviço pago: vale experimentar quando a tradução precisa de mais cuidado.',
  openai: 'Serviço pago (ou o servidor compatível que você configurou).',
  openrouter: 'No modelo gratuito, a qualidade varia de um pedido para outro.',
  ollama: 'Roda no seu computador, sem enviar nada; modelos pequenos traduzem pior.'
}

/** "Refazer tradução": escolhe a IA só para este pedido, sem mudar as Configurações. */
export function RedoTranslation({ onRedo, onCancel }: { onRedo: (provider: AiProvider) => void; onCancel: () => void }) {
  const settings = useQuery({ queryKey: queryKeys.settings, queryFn: () => window.api.settings.get() })
  const keys = useQuery({ ...aiKeysQuery, staleTime: 0 })
  const [picked, setPicked] = useState<AiProvider | null>(null)
  if (!settings.data || !keys.data) return null
  // Só as que dá para usar agora: com chave guardada, ou que não precisam dela.
  const available = AI_PROVIDER_IDS.filter((p) => !AI_PROVIDERS[p].needsKey || keys.data[p])
  const current = settings.data.aiProvider
  const provider = picked ?? available.find((p) => p === current) ?? available[0]

  return (
    <div role="group" aria-label="Refazer tradução" className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-accent bg-accent-soft p-2 text-sm">
      <label className="inline-flex items-center gap-2">
        Traduzir com
        <select value={provider} onChange={(e) => setPicked(e.target.value as AiProvider)} className="rounded-md border border-border bg-surface px-2 py-1.5 text-text">
          {available.map((p) => (
            <option key={p} value={p}>
              {AI_PROVIDERS[p].label} · {settings.data.aiModels[p]}
              {p === current ? ' (em uso)' : ''}
            </option>
          ))}
        </select>
      </label>
      <Button type="button" onClick={() => onRedo(provider)}>
        Refazer
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>
        Cancelar
      </Button>
      <p className="w-full text-xs text-muted">
        {HINT[provider]} Para usar outra, cadastre a chave em Configurações.
      </p>
    </div>
  )
}
