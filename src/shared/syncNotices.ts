import { DRIVE_ROOT_PREFIX } from './drive'

/**
 * Avisos de sincronização mostrados na interface (issue 012). Ficam fora dos componentes para serem testáveis sem DOM.
 */

/** Aviso do diálogo "Excluir curso": só cursos do Drive sincronizam, e só com a sincronização ligada. */
export function deleteCourseSyncNotice(rootPath: string | undefined, syncEnabled: boolean): string | null {
  if (!syncEnabled || !rootPath?.startsWith(DRIVE_ROOT_PREFIX)) return null
  return 'A sincronização está ligada: as anotações deste curso podem ser removidas também dos outros dispositivos (celular).'
}

/** O que a primeira sincronização faz, mostrado antes de ligar. */
export const FIRST_SYNC_NOTICE =
  'Ao ligar, o Tramotak envia ao seu Drive o progresso, as anotações e todos os baralhos, cartas e revisões dos cursos do Drive de uma só vez. ' +
  'Com muitas cartas (por exemplo, um acervo importado do Anki) isso pode demorar e usar bastante rede.'

/** Descrição do que a sincronização leva ao celular — o app Android ainda não exibe flashcards. */
export const SYNC_DESCRIPTION =
  'Progresso e anotações dos cursos do Drive seguem você entre o computador e o celular. Flashcards sincronizam entre computadores; ' +
  'o app Android ainda não os mostra. Os dados passam só pelo seu Drive.'
