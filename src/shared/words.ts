export interface NewWord {
  word: string
  sentence: string
  meaning?: string
  /** Tradução da IA; `meaning` é o que a pessoa escreveu. */
  translation?: string
  /** Palavra de um PDF: a página (e o anexo, se não for o da própria aula). */
  page?: number | null
  assetPath?: string | null
  lessonId?: number | null
  timestampSec?: number | null
}

export interface SavedWord {
  id: number
  word: string
  meaning: string
  translation: string
  page: number | null
  assetPath: string | null
  sentence: string
  lessonId: number | null
  timestampSec: number | null
  learned: boolean
  createdAt: number
  courseTitle: string | null
  lessonTitle: string | null
}

/** Como duas grafias contam como a mesma palavra. */
export const wordKey = (word: string): string => word.trim().toLowerCase().replace(/’/g, "'")
