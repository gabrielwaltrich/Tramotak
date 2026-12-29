export interface NewWord {
  word: string
  sentence: string
  meaning?: string
  lessonId?: number | null
  timestampSec?: number | null
}

export interface SavedWord {
  id: number
  word: string
  meaning: string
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
