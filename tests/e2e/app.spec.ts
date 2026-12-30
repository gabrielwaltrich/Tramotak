import { execFileSync, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import axe from 'axe-core'
import { makePdf } from '../helpers/pdf'

const FIXTURE = join(__dirname, 'fixtures', 'Curso E2E')

let workdir: string

/**
 * Encerra o app à força. No Windows, matar só o processo principal deixa os filhos do Chromium vivos, segurando
 * arquivos do perfil: encerra a árvore inteira.
 */
async function killApp(proc: ChildProcess): Promise<void> {
  const exited = proc.exitCode !== null || proc.signalCode !== null ? Promise.resolve() : new Promise((r) => proc.once('exit', r))
  if (process.platform === 'win32' && proc.pid) {
    try {
      execFileSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      proc.kill()
    }
  } else {
    proc.kill('SIGKILL')
  }
  await exited
}
let coursePath: string
let userData: string

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const args = ['.', `--user-data-dir=${userData}`]
  // Runners Linux de CI não têm o helper SUID do sandbox do Chromium.
  if (process.platform === 'linux' && process.env.CI) args.push('--no-sandbox')
  // Janela flutuante como janela do próprio app (no Wayland seria um processo separado, fora do alcance do Playwright).
  const app = await electron.launch({ args, env: { ...process.env, NODE_ENV: 'production', TRAMOTAK_PIP_MODE: 'window' } })
  // O seletor de pasta é nativo: no teste ele devolve direto a pasta do curso.
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
  }, coursePath)
  const page = await app.firstWindow()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()
  // No Windows do CI o Electron às vezes demora minutos para sair (e o teste estoura o tempo, levando o perfil
  // compartilhado junto). Dá 15 s para fechar normalmente; depois, encerra o processo.
  // O close() do Playwright pode voltar antes de o processo terminar de sair. Abrir o app de novo nesse meio-tempo
  // encontra o armazenamento da janela ainda travado pelo processo antigo, e o localStorage vem vazio.
  const proc = app.process()
  const exited = new Promise<void>((resolve) => {
    if (proc.exitCode !== null || proc.signalCode !== null) resolve()
    else proc.once('exit', () => resolve())
  })
  const close = app.close.bind(app)
  app.close = async () => {
    // Grava o localStorage antes: se o fechamento estourar o prazo e o processo for encerrado, nada se perde.
    await app.evaluate(({ session }) => session.defaultSession.flushStorageData()).catch(() => undefined)
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<'timeout'>((resolve) => (timer = setTimeout(() => resolve('timeout'), 15_000)))
    const started = Date.now()
    const result = await Promise.race([
      close().then(async () => {
        const closedAt = Date.now()
        await exited
        if (Date.now() - closedAt > 200) console.log(`Electron saiu ${Date.now() - closedAt} ms depois do close()`)
        return 'closed' as const
      }),
      timeout
    ])
    clearTimeout(timer)
    if (result === 'timeout') {
      console.log(`Electron não saiu em ${Date.now() - started} ms; encerrando o processo`)
      await killApp(proc)
    }
  }
  return { app, page }
}

test.beforeAll(async () => {
  workdir = await mkdtemp(join(tmpdir(), 'tramotak-e2e-'))
  coursePath = join(workdir, 'Curso E2E')
  userData = join(workdir, 'profile')
  await cp(FIXTURE, coursePath, { recursive: true })
})

test.afterAll(async () => {
  // No Windows, arquivos do perfil podem ficar presos por alguns instantes depois que o app sai.
  await rm(workdir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
})

test('importar → assistir → anotar → concluir, e os dados sobrevivem a um reinício', async () => {
  const { app, page } = await launch()

  // Perfil vazio: as boas-vindas aparecem sozinhas (o percurso completo é testado no fim).
  const welcome = page.getByRole('dialog', { name: 'Boas-vindas ao Tramotak' })
  await expect(welcome).toBeVisible()
  await welcome.getByRole('button', { name: 'Pular introdução' }).click()
  await expect(welcome).toBeHidden()

  // Importar
  await page.getByRole('link', { name: 'Meus Cursos' }).click()
  await page.getByRole('button', { name: 'Importar seu primeiro curso' }).click()
  await page.getByRole('button', { name: 'Escolher pasta' }).click()
  await expect(page.getByText(/1 módulo · 3 aulas · 1 legenda/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Importar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Curso E2E' })).toBeVisible()

  // Assistir: o vídeo precisa avançar de verdade (protocolo + codec H.264)
  await page.getByRole('link', { name: /Boas-vindas/ }).click()
  const video = page.locator('video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 }).toBeGreaterThan(1)
  expect(await video.evaluate((v: HTMLVideoElement) => v.textTracks.length)).toBe(1)

  // Anotar com N
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await page.keyboard.press('n')
  const composer = page.getByRole('textbox', { name: 'Nova anotação' })
  await expect(composer).toBeFocused()
  await composer.fill('Minha primeira anotação')
  await composer.press('Control+Enter')
  await expect(page.getByRole('tabpanel').getByText('Minha primeira anotação')).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Anotações (1)' })).toBeVisible()

  // Concluir
  await page.getByRole('button', { name: 'Concluir' }).click()
  await expect(page.getByRole('button', { name: 'Concluída' })).toBeVisible()

  // Início sugere a próxima aula
  await page.getByRole('link', { name: 'Início' }).click()
  await expect(page.getByText('Próxima aula')).toBeVisible()
  await expect(page.getByText(/Primeiro módulo · Segunda aula/)).toBeVisible()

  await app.close()

  // Reinício: curso, conclusão e anotação continuam lá
  const second = await launch()
  await second.page.getByRole('link', { name: 'Meus Cursos' }).click()
  // 1 de 3 aulas concluída; a duração já foi lida dos vídeos ("12 s").
  await expect(second.page.getByText(/12 s · 33%/)).toBeVisible()
  await second.page.getByRole('button', { name: /^Curso E2E/ }).click()
  await second.page.getByRole('link', { name: /Boas-vindas/ }).click()
  await expect(second.page.getByRole('tabpanel').getByText('Minha primeira anotação')).toBeVisible()
  await second.app.close()
})

test('aula em Markdown abre isolada, sem scripts', async () => {
  const { app, page } = await launch()
  await page.getByRole('link', { name: 'Meus Cursos' }).click()
  await page.getByRole('button', { name: /^Curso E2E/ }).click()
  await page.getByRole('link', { name: /Leia-me/ }).click()
  const frame = page.locator('iframe[title="Conteúdo da aula"]')
  await expect(frame).toHaveAttribute('sandbox', '')
  await expect(frame.contentFrame().getByRole('heading', { name: 'Leia antes' })).toBeVisible()
  await app.close()
})

test('busca global: barra superior e Ctrl+K encontram a anotação e abrem o vídeo no horário dela', async () => {
  const { app, page } = await launch()
  // A barra de pesquisa do topo: digitar com ela focada abre a busca já com a letra
  const bar = page.getByRole('button', { name: /Buscar cursos, aulas/ })
  await bar.focus()
  await page.keyboard.press('p')
  await expect(page.getByRole('combobox', { name: 'Buscar' })).toHaveValue('p')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('combobox', { name: 'Buscar' })).toHaveCount(0)

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K')
  const input = page.getByRole('combobox', { name: 'Buscar' })
  await expect(input).toBeFocused()

  // Sem acento e só o começo da palavra
  await input.fill('primeira anot')
  const note = page.getByRole('group', { name: 'Anotações' }).getByRole('option')
  await expect(note).toHaveCount(1)
  await expect(note).toContainText('Boas-vindas')

  await input.fill('boas')
  await expect(page.getByRole('group', { name: 'Aulas' }).getByRole('option')).toContainText('Boas-vindas')

  await input.fill('primeira anotacao')
  await expect(note).toHaveCount(1)
  await input.press('Enter')

  await expect(page).toHaveURL(/#\/lesson\/\d+\?t=\d+$/)
  const t = Number(new URL(page.url().replace('#/', '')).searchParams.get('t'))
  const video = page.locator('video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(t)
  await app.close()
})

test('flashcards: anotação vira carta, estudo com teclado e link de volta para a aula', async () => {
  const { app, page } = await launch()
  await page.getByRole('link', { name: 'Meus Cursos' }).click()
  await page.getByRole('button', { name: /^Curso E2E/ }).click()
  await page.getByRole('link', { name: /Boas-vindas/ }).click()

  // Criar a carta a partir da anotação do primeiro teste
  await page.getByRole('tabpanel').getByText('Minha primeira anotação').hover()
  await page.getByRole('button', { name: 'Criar flashcard' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Frente (pergunta)')).toHaveValue('Minha primeira anotação')
  await expect(dialog.getByLabel('Baralho')).toContainText('Novo baralho: Curso E2E')
  await dialog.getByLabel('Verso (resposta)').fill('Resposta da carta')
  await dialog.getByRole('button', { name: 'Criar carta' }).click()
  await expect(page.getByText('Carta criada em “Curso E2E”')).toBeVisible()

  // Estudar: Espaço revela, 4 = Fácil
  await page.getByRole('link', { name: 'Flashcards' }).click()
  await expect(page.getByText('1 novas')).toBeVisible()
  await page.getByRole('button', { name: 'Estudar' }).click()
  await expect(page.getByText('Minha primeira anotação')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.getByText('Resposta da carta')).toBeVisible()
  // FSRS: carta nova respondida "Fácil" vai para ~8 dias (a prévia não tem variação aleatória)
  await expect(page.getByRole('button', { name: /Fácil\s*8 dias/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Ver na aula: Boas-vindas/ })).toHaveAttribute('href', /#\/lesson\/\d+\?t=\d+/)
  await page.keyboard.press('4')
  await expect(page.getByText('Parabéns! Você terminou este baralho por hoje.')).toBeVisible()

  // A carta passou a ser revisão, para daqui a 6–10 dias (8 com a variação aleatória)
  await page.getByRole('link', { name: 'Ver baralho' }).click()
  await expect(page.getByText('Revisão')).toBeVisible()
  await expect(page.getByText(/^em (6|7|8|9|10) dias$/)).toBeVisible()
  await expect(page.getByText('Revisão')).toHaveAttribute('title', /Chance de lembrar hoje: 100%/)
  await app.close()
})

test('planner e progresso: tarefa de hoje aparece no Início e conclui de lá; progresso mostra o estudo', async () => {
  const { app, page } = await launch()
  // Notificações reais do sistema não fazem sentido no CI.
  await page.evaluate(() => window.api.settings.update({ notificationsEnabled: false }))

  await page.getByRole('link', { name: 'Planner' }).click()
  await page.getByRole('button', { name: 'Nova tarefa' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Título').fill('Revisar o primeiro módulo')
  const today = await page.evaluate(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  await dialog.getByLabel('Agendada para').fill(today)
  await dialog.getByLabel('Duração (min)').fill('25')
  await dialog.getByLabel('Curso').selectOption({ label: 'Curso E2E' })
  await dialog.getByRole('button', { name: 'Criar tarefa' }).click()
  await expect(page.getByRole('region', { name: 'A fazer' }).getByText('Revisar o primeiro módulo')).toBeVisible()

  // Calendário: a tarefa está no dia de hoje
  await page.getByRole('tab', { name: 'Calendário' }).click()
  await expect(page.getByRole('button', { name: new RegExp(`^${today}, 1 tarefa`) })).toBeVisible()

  // Início: painel Hoje conclui a tarefa
  await page.getByRole('link', { name: 'Início' }).click()
  // O item sai da lista na hora (atualização otimista): `check()` falharia ao conferir um elemento já removido.
  await page.getByRole('checkbox', { name: 'Concluir Revisar o primeiro módulo' }).click()
  await expect(page.getByText('“Revisar o primeiro módulo” concluída')).toBeVisible()
  await page.getByRole('link', { name: 'Planner' }).click()
  await page.getByRole('tab', { name: 'Quadro' }).click()
  await expect(page.getByRole('region', { name: 'Concluído' }).getByText('Revisar o primeiro módulo')).toBeVisible()

  // Progresso: aula concluída no primeiro teste, sequência e histórico
  await page.getByRole('link', { name: 'Progresso' }).click()
  await expect(page.getByText('Aulas concluídas')).toBeVisible()
  await expect(page.getByRole('img', { name: /Mapa de atividade/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Boas-vindas/ })).toBeVisible()
  await page.getByLabel('Filtrar histórico').fill('nada disso existe')
  await expect(page.getByText('Nenhuma aula encontrada.')).toBeVisible()
  await app.close()
})

test('plano de estudos: prévia, aulas distribuídas no Planner e no Início, e apagar', async () => {
  const { app, page } = await launch()
  await page.getByRole('link', { name: 'Meus Cursos' }).click()
  await page.getByRole('button', { name: /^Curso E2E/ }).click()
  await page.getByRole('button', { name: /Criar plano de estudos/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'Minutos por dia' }).click()
  await dialog.getByRole('button', { name: '15 min' }).click()
  // Todos os dias da semana, para hoje ter aula em qualquer dia em que o teste rodar
  for (const day of ['Dom', 'Sáb']) await dialog.getByRole('button', { name: day, exact: true }).click()
  await expect(dialog.getByText('Aulas que faltam')).toBeVisible()
  await expect(dialog.getByText('Termina em')).toBeVisible()
  await dialog.getByRole('button', { name: 'Criar plano', exact: true }).click()
  await expect(page.getByText(/Plano salvo: termina em/)).toBeVisible()

  const card = page.getByRole('region', { name: 'Plano de estudos de Curso E2E' })
  await expect(card.getByText(/^Termina em/)).toBeVisible()
  await expect(card.getByText(/^Hoje ·/)).toBeVisible()
  await expect(card.getByRole('link', { name: /Segunda aula/ })).toBeVisible()

  // Planner e Início mostram o dia de hoje do plano, com as aulas
  await page.getByRole('link', { name: 'Planner' }).click()
  await expect(page.getByRole('region', { name: 'Plano de estudos de Curso E2E' })).toBeVisible()
  await page.getByRole('link', { name: 'Início' }).click()
  await page.getByRole('link', { name: /Segunda aula/ }).first().click()
  await expect(page.getByRole('heading', { name: /Segunda aula/ })).toBeVisible()

  // Apagar o plano tira as tarefas pendentes dele
  await page.getByRole('link', { name: 'Meus Cursos' }).click()
  await page.getByRole('button', { name: /^Curso E2E/ }).click()
  await page.getByRole('button', { name: 'Editar' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Apagar plano' }).click()
  await expect(page.getByText(/Plano apagado/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Criar plano de estudos/ })).toBeVisible()
  await app.close()
})

test('questões: editor, simulado com correção imediata, envio e resultado', async () => {
  const { app, page } = await launch()
  await page.getByRole('link', { name: 'Questões' }).click()
  await page.getByRole('button', { name: 'Criar banco' }).click()
  await page.getByRole('dialog').getByLabel('Nome').fill('Banco E2E')
  await page.getByRole('dialog').getByRole('button', { name: 'Criar' }).click()
  await expect(page.getByRole('heading', { name: 'Banco E2E' })).toBeVisible()

  // Múltipla escolha com LaTeX
  await page.getByRole('button', { name: 'Nova questão' }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByLabel('Enunciado').fill('Derivada de $x^2$?')
  await expect(dialog.getByText('Prévia:')).toBeVisible()
  await dialog.getByLabel('Texto da alternativa A').fill('$2x$')
  await dialog.getByLabel('Texto da alternativa B').fill('$x$')
  await dialog.getByLabel('Alternativa A correta').check()
  await dialog.getByLabel('Explicação (aparece na correção)').fill('Regra do tombo')
  await dialog.getByRole('button', { name: 'Criar questão' }).click()

  // Verdadeiro ou falso
  await page.getByRole('button', { name: 'Nova questão' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Tipo').selectOption('truefalse')
  await dialog.getByLabel('Enunciado').fill('O céu é verde')
  await dialog.getByLabel('Falsa').check()
  await dialog.getByRole('button', { name: 'Criar questão' }).click()
  await expect(page.getByRole('tab', { name: 'Questões (2)' })).toBeVisible()

  // Simulado com correção a cada questão, sem embaralhar
  await page.getByRole('tab', { name: /Simulados/ }).click()
  await page.getByRole('button', { name: 'Novo simulado' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByLabel('Nome').fill('Simulado E2E')
  await dialog.getByRole('radio', { name: 'A cada questão' }).click()
  await dialog.getByLabel('Embaralhar a ordem das questões').uncheck()
  await dialog.getByLabel('Embaralhar as alternativas').uncheck()
  await dialog.getByRole('button', { name: 'Criar simulado' }).click()
  await page.getByRole('button', { name: 'Começar' }).click()

  // Questão 1: acerta e vê a explicação na hora
  await expect(page.getByText('Questão 1 de 2')).toBeVisible()
  await page.getByRole('radio', { name: /^A/ }).click()
  await page.getByRole('button', { name: 'Responder' }).click()
  await expect(page.getByText('certa', { exact: true })).toBeVisible()
  await expect(page.getByText('Regra do tombo')).toBeVisible()
  await page.getByRole('button', { name: /Próxima/ }).click()

  // Questão 2: erra
  await page.getByRole('radio', { name: 'Verdadeiro' }).click()
  await page.getByRole('button', { name: 'Responder' }).click()
  await expect(page.getByText('errada', { exact: true })).toBeVisible()

  await page.getByRole('main').getByRole('button', { name: 'Enviar prova' }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText('50%')).toBeVisible()
  await expect(page.getByText('Reprovado (corte 60%)')).toBeVisible()

  // Desempenho do banco
  await page.getByRole('link', { name: 'Voltar ao banco' }).click()
  await page.getByRole('tab', { name: 'Desempenho' }).click()
  await expect(page.getByText(/1 tentativa · média 50%/)).toBeVisible()
  await app.close()
})

test('cadernos e mapas: Markdown seguro com fórmula, salvamento automático e mapa pelo teclado', async () => {
  const { app, page } = await launch()
  await page.evaluate(() => {
    ;(window as unknown as { __alerted: boolean }).__alerted = false
    window.alert = () => {
      ;(window as unknown as { __alerted: boolean }).__alerted = true
    }
  })

  // Caderno
  await page.getByRole('link', { name: 'Cadernos' }).click()
  await page.getByRole('button', { name: 'Criar caderno' }).click()
  await page.getByRole('dialog').getByLabel('Nome').fill('Caderno E2E')
  await page.getByRole('dialog').getByRole('button', { name: 'Criar' }).click()
  await page.getByRole('button', { name: 'Clique para escrever…' }).click()
  await page.getByLabel('Texto do bloco').fill('# Resumo\n\nFórmula $x^2$ e <img src=x onerror="alert(1)">')
  await page.getByLabel('Título da página').click() // sai da edição do bloco
  await expect(page.getByRole('heading', { name: 'Resumo' })).toBeVisible()
  await expect(page.locator('.prose-tk .katex')).toHaveCount(1)
  await expect(page.locator('.prose-tk img[onerror]')).toHaveCount(0)
  await expect(page.getByText('Salvo')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __alerted: boolean }).__alerted)).toBe(false)

  // Busca encontra o conteúdo do caderno
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K')
  await page.getByRole('combobox', { name: 'Buscar' }).fill('resumo')
  await expect(page.getByRole('group', { name: 'Cadernos' }).getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Escape')

  // Mapa mental
  await page.getByRole('link', { name: 'Mapas Mentais' }).click()
  await page.getByRole('button', { name: 'Criar mapa' }).click()
  await page.getByRole('dialog').getByLabel('Tema central').fill('Biologia')
  await page.getByRole('dialog').getByRole('button', { name: 'Criar' }).click()
  await expect(page.locator('[data-node-id]')).toHaveCount(1)
  await page.getByLabel('Mapa mental').focus()
  await page.keyboard.press('Tab')
  await page.getByLabel('Texto do tópico').fill('Célula')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.getByLabel('Texto do tópico').fill('Genética')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-node-id]')).toHaveCount(3)
  await page.keyboard.press('Delete')
  await expect(page.locator('[data-node-id]')).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(page.locator('[data-node-id]')).toHaveCount(3)
  await expect(page.getByText('Salvo')).toBeVisible()

  // O mapa salvo reaparece na lista
  await page.getByLabel('Voltar para mapas mentais').click()
  await expect(page.getByText('3 tópicos')).toBeVisible()
  await app.close()
})

test('anotações: todas num lugar só, busca e envio para um caderno com horário clicável', async () => {
  const { app, page } = await launch()
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Anotações' }).click()
  await expect(page.getByRole('heading', { name: 'Anotações', exact: true })).toBeVisible()
  const lesson = page.getByRole('region', { name: /Boas-vindas/ })
  await expect(lesson.getByText('Minha primeira anotação')).toBeVisible()
  await expect(page.getByText(/1 anotação em 1 aula/)).toBeVisible()

  await page.getByLabel('Buscar nas anotações').fill('nada disso')
  await expect(page.getByText('Nenhuma anotação encontrada.')).toBeVisible()
  await page.getByLabel('Buscar nas anotações').fill('primeira')
  await lesson.getByRole('checkbox', { name: 'Selecionar anotação' }).check()
  await expect(page.getByText('1 selecionada')).toBeVisible()

  await page.getByRole('button', { name: 'Enviar para caderno' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Caderno', { exact: true }).selectOption({ label: 'Novo caderno…' })
  await dialog.getByLabel('Nome do caderno novo').fill('Resumo do Curso E2E')
  await dialog.getByRole('button', { name: 'Enviar' }).click()
  await expect(dialog.getByText(/1 anotação enviada para Resumo do Curso E2E/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Abrir caderno' }).click()

  // No caderno: atalho para a aula e o horário como link que abre o vídeo naquele ponto
  await expect(page.getByRole('button', { name: /Aula\s*Boas-vindas/ })).toBeVisible()
  const time = page.getByRole('link', { name: /^\d+:\d\d$/ })
  await expect(time).toHaveAttribute('href', /^#\/lesson\/\d+\?t=\d+$/)
  await time.click()
  await expect(page.getByRole('heading', { name: /Boas-vindas/ })).toBeVisible()
  await expect(page).toHaveURL(/#\/lesson\/\d+\?t=\d+/)
  await app.close()
})

test('vídeo HEVC e .ts: o player detecta, converte sozinho e passa a mostrar a imagem', async () => {
  // Vídeo HEVC gerado na hora com o FFmpeg embutido
  const { execFileSync } = await import('node:child_process')
  const { mkdirSync } = await import('node:fs')
  const ffmpeg = (await import('ffmpeg-static')).default as unknown as string
  const hevcCourse = join(workdir, 'Curso HEVC')
  mkdirSync(join(hevcCourse, '1. Módulo'), { recursive: true })
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10:duration=4', '-f', 'lavfi', '-i', 'sine=duration=4', '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error', '-c:a', 'aac', join(hevcCourse, '1. Módulo', '1. Aula HEVC.mp4')])
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10:duration=4', '-f', 'lavfi', '-i', 'sine=duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'mpegts', join(hevcCourse, '1. Módulo', '2. Aula TS.ts')])

  const { app, page } = await launch()
  const lessonId = await page.evaluate(async (path) => {
    const id = await window.api.courses.import({ path, title: 'Curso HEVC', structure: 'auto', numbering: 'dot' })
    return (await window.api.courses.get(id)).modules[0].lessons[0].id
  }, hevcCourse)
  await page.evaluate((id) => (location.hash = `#/lesson/${id}`), lessonId)

  // Sem a verificação, o Chromium tocaria só o áudio com tela preta, sem erro nenhum
  // Sem clicar em nada: a conversão começa sozinha
  const video = page.locator('video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 60_000 }).toBe(320)
  await expect(page.getByText('Este vídeo não pode ser reproduzido aqui')).toHaveCount(0)

  // Aula em .ts: também converte sozinha para MP4
  await page.getByRole('link', { name: /Aula TS/ }).click()
  await expect(page.getByRole('heading', { name: 'Aula TS' })).toBeVisible()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 60_000 }).toBe(320)
  await expect(page.getByText('Este vídeo não pode ser reproduzido aqui')).toHaveCount(0)
  await app.close()
})

test('organizar pastas: remonta os módulos de um curso já importado sem perder o que foi feito', async () => {
  const { app, page } = await launch()
  await page.getByRole('link', { name: 'Meus Cursos' }).click()
  await page.getByRole('button', { name: /^Curso E2E/ }).click()
  const counts = () => page.evaluate(() => Promise.all([window.api.courses.list(), window.api.notes.all()]).then(([c, n]) => [c.find((x) => x.title === 'Curso E2E')!.completedCount, n.length]))
  const before = await counts()
  await page.getByRole('button', { name: 'Organizar pastas' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('group', { name: 'Prévia da organização' })).toContainText('Primeiro módulo')
  await dialog.getByRole('button', { name: 'Reorganizar' }).click()
  await expect(page.getByText('Pastas reorganizadas')).toBeVisible()
  expect(await counts()).toEqual(before)
  await app.close()
})

test('IA: provedor local gera flashcards de uma aula, revisão escolhe e salva no baralho', async () => {
  // Servidor falso no formato do Ollama: devolve cartas e guarda o que recebeu
  const { createServer } = await import('node:http')
  const received: { model: string; format: string; user: string }[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.0.0-teste' }))
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'modelo-teste' }] }))
    const data = JSON.parse(body)
    received.push({ model: data.model, format: data.format, user: data.messages.at(-1).content })
    const cards = [
      { front: 'O que a legenda diz?', back: 'Olá' },
      { front: 'Carta descartada', back: 'não salvar' }
    ]
    res.end(JSON.stringify({ message: { content: JSON.stringify({ cards }) } }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port

  const { app, page } = await launch()
  try {
    await page.getByRole('link', { name: 'Configurações' }).click()
    await page.getByRole('radio', { name: 'Ollama (local)' }).click()
    await page.locator('#ai-url').fill(`http://127.0.0.1:${port}`)
    await page.locator('#ai-url').locator('..').getByRole('button', { name: 'Salvar' }).click()
    await expect(page.getByText('Ollama 0.0.0-teste encontrado')).toBeVisible()
    await page.getByRole('button', { name: 'modelo-teste' }).click()
    await expect.poll(() => page.evaluate(() => window.api.settings.get().then((s) => s.aiModels.ollama))).toBe('modelo-teste')

    // Do player para a IA, já com a aula escolhida (legenda + anotação como material)
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso E2E/ }).click()
    await page.getByRole('link', { name: /Boas-vindas/ }).click()
    await page.getByRole('link', { name: 'Gerar com IA' }).click()
    // Por padrão só a fala da aula (legenda) vai para a IA; as anotações ficam desmarcadas
    await expect(page.getByRole('checkbox', { name: /Legenda · \d+ caracteres/ })).toBeChecked()
    await expect(page.getByRole('checkbox', { name: /Minhas anotações/ })).not.toBeChecked()
    // A legenda do curso de teste é curta demais sozinha; as anotações entram quando a pessoa marca
    await expect(page.getByText(/Material curto demais/)).toBeVisible()
    await page.getByRole('checkbox', { name: /Minhas anotações/ }).check()
    await page.getByRole('button', { name: 'Gerar flashcards' }).click()

    await expect(page.getByText('Revisar e salvar · flashcards')).toBeVisible()
    expect(received).toHaveLength(1)
    expect(received[0]).toMatchObject({ model: 'modelo-teste', format: 'json' })
    expect(received[0].user).toContain('Olá, legenda de teste')
    expect(received[0].user).toContain('## Anotações do estudante')
    expect(received[0].user).toContain('Minha primeira anotação')
    expect(received[0].user).not.toContain('Boas-vindas')
    expect(received[0].user).not.toContain('Curso E2E')

    await page.getByRole('checkbox', { name: 'Incluir carta 2' }).uncheck()
    await page.locator('#ai-deck').selectOption('new')
    await page.locator('#ai-deck-name').fill('Baralho da IA')
    await page.getByRole('button', { name: 'Salvar', exact: true }).click()

    await expect(page.getByRole('heading', { name: 'Baralho da IA' })).toBeVisible()
    await expect(page.getByText('O que a legenda diz?')).toBeVisible()
    await expect(page.getByText('Carta descartada')).toHaveCount(0)
  } finally {
    await app.close()
    server.close()
  }
})

test('conversa com a IA: resposta em tempo real só com a fala da aula e horário clicável', async () => {
  const { createServer } = await import('node:http')
  const received: { system: string; user: string }[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.0.0-teste' }))
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'modelo-teste' }] }))
    const data = JSON.parse(body)
    received.push({ system: data.messages[0].content, user: data.messages.at(-1).content })
    res.setHeader('content-type', 'application/x-ndjson')
    for (const piece of ['A aula diz ', '“olá” logo no início [0:00].']) res.write(JSON.stringify({ message: { content: piece } }) + '\n')
    res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port

  const { app, page } = await launch()
  try {
    await page.evaluate((url) => window.api.settings.update({ aiProvider: 'ollama', ollamaUrl: url, aiModels: { gemini: 'g', openrouter: 'o', ollama: 'modelo-teste', anthropic: 'a', openai: 'x' } }), `http://127.0.0.1:${port}`)
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso E2E/ }).click()
    await page.getByRole('link', { name: /Boas-vindas/ }).click()
    await page.getByRole('tab', { name: 'Perguntar à IA' }).click()
    await expect(page.getByText(/Base: legenda do curso/)).toBeVisible()

    const input = page.getByRole('textbox', { name: 'Pergunta para a IA' })
    await input.fill('O que a aula fala no começo?')
    await input.press('Enter')
    await expect(page.getByText('“olá” logo no início')).toBeVisible()

    // Só a fala, com marcas de tempo; sem título da aula nem nome do curso
    expect(received).toHaveLength(1)
    expect(received[0].system).toContain('[0:00] Olá, legenda de teste')
    expect(received[0].system).not.toContain('Boas-vindas')
    expect(received[0].system).not.toContain('Curso E2E')
    expect(received[0].user).toMatch(/^\[momento do vídeo: 0:\d\d\] O que a aula fala no começo\?$/)

    // O horário da resposta vira botão que leva o vídeo até ele
    const video = page.locator('video')
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause()
      v.currentTime = 5
    })
    await page.getByRole('button', { name: 'Ir para 0:00 no vídeo' }).click()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(1)

    // A conversa fica salva na aula
    await page.getByRole('tab', { name: /Anotações/ }).click()
    await page.getByRole('tab', { name: 'Perguntar à IA' }).click()
    await expect(page.getByText('O que a aula fala no começo?')).toBeVisible()
  } finally {
    await app.close()
    server.close()
  }
})

test('conversa sobre o curso: termos pela IA, busca local, só trechos sem títulos e citação que abre a aula no minuto', async () => {
  const { createServer } = await import('node:http')
  const received: { format: string; system: string; user: string }[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.0.0-teste' }))
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'modelo-teste' }] }))
    const data = JSON.parse(body)
    received.push({ format: data.format ?? '', system: data.messages[0].content, user: data.messages.at(-1).content })
    if (data.format === 'json') {
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ message: { content: JSON.stringify({ terms: ['legenda', 'saudação'] }) } }))
    }
    const ref = /\[(A\d+ \d+:\d{2})\] Olá/.exec(data.messages[0].content)?.[1] ?? 'nada'
    res.setHeader('content-type', 'application/x-ndjson')
    res.write(JSON.stringify({ message: { content: `A saudação está em [${ref}].` } }) + '\n')
    res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port

  const { app, page } = await launch()
  try {
    await page.evaluate((url) => window.api.settings.update({ aiProvider: 'ollama', ollamaUrl: url, aiModels: { gemini: 'g', openrouter: 'o', ollama: 'modelo-teste', anthropic: 'a', openai: 'x' } }), `http://127.0.0.1:${port}`)
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso E2E/ }).click()
    await page.getByRole('button', { name: 'Perguntar ao curso' }).click()
    const panel = page.getByRole('complementary', { name: 'Perguntar ao curso' })
    // Legenda da aula de vídeo e o texto do Leia-me entram; a segunda aula (sem legenda) não
    await expect(panel.getByText(/Base: 2 de 3 aulas/)).toBeVisible()

    await panel.getByRole('textbox', { name: 'Pergunta sobre o curso' }).fill('Onde está a saudação?')
    await page.keyboard.press('Enter')
    const cite = panel.getByRole('button', { name: /Abrir Boas-vindas · 0:0\d/ })
    await expect(cite).toBeVisible()
    await expect(panel.getByText(/1 trecho de 1 aula/)).toBeVisible()

    // 1º pedido: termos de busca (JSON); 2º: resposta só com os trechos, sem títulos nem nome do curso
    expect(received.map((r) => r.format)).toEqual(['json', ''])
    expect(received[0].user).toContain('Onde está a saudação?')
    const material = received[1].system.slice(received[1].system.lastIndexOf('<material>'))
    expect(material).toMatch(/### A\d+\n\[A\d+ 0:0\d\] Olá, legenda de teste/)
    expect(material).not.toContain('Boas-vindas')
    expect(material).not.toContain('Curso E2E')

    // A conversa fica salva; a citação abre a aula no minuto
    await page.reload()
    await expect(page.getByRole('complementary', { name: 'Perguntar ao curso' }).getByText('Onde está a saudação?')).toBeVisible()
    await page.getByRole('complementary', { name: 'Perguntar ao curso' }).getByRole('button', { name: /Abrir Boas-vindas/ }).click()
    await expect(page.getByRole('heading', { name: 'Boas-vindas' })).toBeVisible()
    expect(await page.evaluate(() => location.hash)).toMatch(/#\/lesson\/\d+\?t=\d+/)

    // Fecha o painel (a escolha fica guardada para os próximos testes)
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso E2E/ }).click()
    await page.getByRole('button', { name: 'Fechar a conversa' }).click()
  } finally {
    await app.close()
    server.close()
  }
})

test('gerar do curso inteiro: flashcards aula por aula, salvos direto no baralho e ligados à aula', async () => {
  const { readFile, writeFile } = await import('node:fs/promises')
  const srt = join(coursePath, '01. Primeiro módulo', '01. Boas-vindas.pt-BR.srt')
  const original = await readFile(srt, 'utf8')
  await writeFile(srt, `${original.trimEnd()}\n\n2\n00:00:01,000 --> 00:00:03,000\n${'O comando ls lista os arquivos de um diretório e o cd muda de pasta. '.repeat(5)}\n`)

  const { createServer } = await import('node:http')
  const received: string[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.0.0-teste' }))
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'modelo-teste' }] }))
    received.push(JSON.parse(body).messages.at(-1).content)
    const cards = [
      { front: 'Que comando lista arquivos?', back: 'ls' },
      { front: 'No vídeo, qual comando aparece primeiro?', back: 'ls' }
    ]
    res.end(JSON.stringify({ message: { content: JSON.stringify({ cards }) } }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port

  const { app, page } = await launch()
  let deckId: number | null = null
  try {
    await page.evaluate((url) => window.api.settings.update({ aiProvider: 'ollama', ollamaUrl: url, aiModels: { gemini: 'g', openrouter: 'o', ollama: 'modelo-teste', anthropic: 'a', openai: 'x' } }), `http://127.0.0.1:${port}`)
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso E2E/ }).click()
    await page.getByRole('link', { name: 'Gerar flashcards ou questões do curso com a IA' }).click()

    await expect(page.getByRole('radio', { name: 'Curso inteiro' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByText(/1 aula com transcrição, legenda, texto ou PDF, de 3 no escopo/)).toBeVisible()
    await expect(page.getByRole('checkbox', { name: /Primeiro módulo/ })).toBeVisible()
    await page.locator('#ai-per-lesson').fill('2')
    await expect(page.getByText('Até 2 cartas · 1 pedido a Ollama (local)')).toBeVisible()
    await page.getByRole('button', { name: 'Gerar para 1 aula' }).click()

    const progress = page.getByRole('region', { name: 'Andamento da geração do curso' })
    await expect(progress.getByText('Pronto')).toBeVisible()
    await expect(progress.getByText(/1 carta salva em Curso E2E — flashcards da IA · 1 descartadas/)).toBeVisible()
    expect(received).toHaveLength(1)
    expect(received[0]).toContain('O comando ls lista os arquivos')
    expect(received[0]).not.toContain('Boas-vindas')
    expect(received[0]).not.toContain('Curso E2E')

    await progress.getByRole('link', { name: 'Curso E2E — flashcards da IA' }).click()
    await expect(page.getByRole('heading', { name: 'Curso E2E — flashcards da IA' })).toBeVisible()
    deckId = await page.evaluate(() => Number(location.hash.match(/flashcards\/(\d+)/)![1]))
    const cards = await page.evaluate((id) => window.api.decks.get(id).then((d) => d.cards.map((c) => [c.front, c.lessonTitle])), deckId)
    expect(cards).toEqual([['Que comando lista arquivos?', 'Boas-vindas']])
  } finally {
    // Os testes seguintes contam baralhos e cartas
    if (deckId !== null) await page.evaluate((id) => window.api.decks.delete(id), deckId).catch(() => {})
    await app.close()
    server.close()
    await writeFile(srt, original)
  }
})

test('revisão pós-aula: ao terminar o vídeo, perguntas só da fala da aula, correção na hora e erradas viram flashcard', async () => {
  // Legenda mais longa só neste teste: a revisão precisa de material suficiente
  const { readFile, writeFile } = await import('node:fs/promises')
  const srt = join(coursePath, '01. Primeiro módulo', '01. Boas-vindas.pt-BR.srt')
  const original = await readFile(srt, 'utf8')
  await writeFile(
    srt,
    `${original.trimEnd()}\n\n2\n00:00:01,000 --> 00:00:02,000\nO comando ls lista os arquivos de um diretório e o comando cd muda o diretório atual.\n\n3\n00:00:02,000 --> 00:00:03,000\nO kernel é a parte do sistema operacional que conversa diretamente com o hardware da máquina.\n`
  )

  const { createServer } = await import('node:http')
  const received: { system: string; user: string; format: string }[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.0.0-teste' }))
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'modelo-teste' }] }))
    const data = JSON.parse(body)
    received.push({ system: data.messages[0].content, user: data.messages.at(-1).content, format: data.format })
    const questions = [
      { type: 'single', statement: 'Qual comando lista os arquivos de um diretório?', options: ['ls', 'cd', 'pwd'], correct: [0], explanation: 'O ls lista o conteúdo.' },
      { type: 'truefalse', statement: 'No vídeo, o professor usou o comando ls.', answer: true },
      { type: 'truefalse', statement: 'O kernel conversa diretamente com o hardware.', answer: true, explanation: 'É o núcleo do sistema.' }
    ]
    res.end(JSON.stringify({ message: { content: JSON.stringify({ questions }) } }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port

  const { app, page } = await launch()
  try {
    await page.evaluate(
      (url) =>
        window.api.settings.update({
          aiProvider: 'ollama',
          ollamaUrl: url,
          aiModels: { gemini: 'g', openrouter: 'o', ollama: 'modelo-teste', anthropic: 'a', openai: 'x' },
          review: { enabled: true, count: 3 }
        }),
      `http://127.0.0.1:${port}`
    )
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso E2E/ }).click()
    await page.getByRole('link', { name: /Boas-vindas/ }).click()
    await expect(page.getByRole('button', { name: /Revisão rápida/ })).toBeVisible()

    // O vídeo termina: a contagem para a próxima aula oferece a revisão, e a faixa abaixo do título também
    const video = page.locator('video')
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 }).toBeGreaterThan(0)
    await video.evaluate((v: HTMLVideoElement) => {
      v.currentTime = Math.max(0, v.duration - 0.3)
      void v.play()
    })
    await expect(page.getByText(/Próxima aula em/)).toBeVisible()
    await expect(page.getByText('Aula concluída. Que tal 3 perguntas rápidas sobre o assunto?')).toBeVisible()
    await page.getByRole('button', { name: 'Revisar (3 perguntas)' }).click()
    const dialog = page.getByRole('dialog', { name: 'Revisão rápida' })
    await expect(dialog.getByText('Pergunta 1 de 2')).toBeVisible()
    // A contagem parou: continua na mesma aula
    await page.waitForTimeout(1500)
    await expect(page.getByRole('heading', { name: 'Boas-vindas' })).toBeVisible()

    // Só a fala da aula foi para a IA; a pergunta sobre o vídeo foi descartada
    expect(received).toHaveLength(1)
    expect(received[0].format).toBe('json')
    expect(received[0].user).toContain('Crie 3 questões')
    expect(received[0].user).toContain('O kernel é a parte do sistema operacional')
    expect(received[0].user).not.toContain('Boas-vindas')
    expect(received[0].user).not.toContain('Curso E2E')
    expect(received[0].user).not.toContain('Minha primeira anotação')

    // Errar pela tecla 2 (as teclas não vão para o player), virar flashcard, acertar a seguinte
    await page.keyboard.press('2')
    await expect(dialog.getByText('Não foi dessa vez.')).toBeVisible()
    await expect(dialog.getByText('O ls lista o conteúdo.')).toBeVisible()
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
    await dialog.getByRole('button', { name: 'Virar flashcard' }).click()
    await expect(dialog.getByText('Flashcard criado')).toBeVisible()
    await page.getByRole('button', { name: /Próxima pergunta/ }).click()
    await expect(dialog.getByText('Pergunta 2 de 2')).toBeVisible()
    await dialog.getByRole('radio', { name: 'Verdadeiro' }).click()
    await expect(dialog.getByText('Certo!')).toBeVisible()
    await page.getByRole('button', { name: /Ver resultado/ }).click()
    await expect(dialog.getByText('Você acertou 1 de 2.')).toBeVisible()
    // A errada já virou carta: não oferece criar de novo
    await expect(dialog.getByRole('button', { name: /Criar o flashcard/ })).toHaveCount(0)

    const cards = await page.evaluate(async () => {
      const course = (await window.api.courses.list()).find((c) => c.title === 'Curso E2E')!
      const deck = await window.api.decks.get(await window.api.decks.forCourse(course.id))
      return deck.cards.map((c) => ({ id: c.id, front: c.front, back: c.back, lesson: c.lessonTitle }))
    })
    const card = cards.find((c) => c.front === 'Qual comando lista os arquivos de um diretório?')
    expect(card).toMatchObject({ back: 'ls\n\nO ls lista o conteúdo.', lesson: 'Boas-vindas' })
    // Os testes seguintes contam as cartas do baralho do curso
    await page.evaluate((id) => window.api.cards.delete(id), card!.id)

    // Fechar e reabrir: o resultado ficou salvo e dá para refazer sem gerar de novo
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: /Revisão rápida 1\/2/ })).toBeVisible()
    await page.getByRole('button', { name: /Revisão rápida/ }).click()
    await expect(dialog.getByText('Você acertou 1 de 2.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Refazer' }).click()
    await expect(dialog.getByText('Pergunta 1 de 2')).toBeVisible()
    expect(received).toHaveLength(1)
    await page.keyboard.press('Escape')

    // Desligada nas Configurações: sem oferta ao concluir, mas o botão continua
    await page.evaluate(() => window.api.settings.update({ review: { enabled: false, count: 3 } }))
    await page.reload()
    await expect(page.getByRole('button', { name: /Revisão rápida/ })).toBeVisible()
    await page.getByRole('button', { name: 'Concluída' }).click()
    await page.getByRole('button', { name: 'Concluir' }).click()
    await expect(page.getByText(/Que tal 3 perguntas/)).toHaveCount(0)
    await page.evaluate(() => window.api.settings.update({ review: { enabled: true, count: 4 } }))
  } finally {
    await app.close()
    server.close()
    await writeFile(srt, original)
  }
})

test('PDF no leitor do app: busca, grifo, anotação na página, conclusão no fim, última página e anexo PDF', async () => {
  const { copyFile, mkdir, writeFile } = await import('node:fs/promises')
  const root = join(workdir, 'Curso PDF')
  await mkdir(root, { recursive: true })
  const filler = (n: number) => Array.from({ length: 34 }, (_, i) => `Linha ${i + 1} da pagina ${n}: o sistema operacional gerencia processos e memoria.`)
  await writeFile(
    join(root, '01 Apostila.pdf'),
    makePdf([
      ['Capitulo 1', ...filler(1)],
      ['Capitulo 2', 'Containers compartilham o kernel do hospedeiro.', ...filler(2)],
      ['Capitulo 3', ...filler(3)]
    ])
  )
  await copyFile(join(FIXTURE, '01. Primeiro módulo', '01. Boas-vindas.mp4'), join(root, '02 Aula.mp4'))
  await writeFile(join(root, '02 Aula.pdf'), makePdf([['Resumo da aula'], ['O comando ls lista arquivos.']]))

  const { app, page } = await launch()
  let courseId: number | null = null
  try {
    // Janela pequena (a do Windows no CI): os menus do leitor precisam caber e não sumir.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1008, 681))
    courseId = await page.evaluate((path) => window.api.courses.import({ path, title: 'Curso PDF', structure: 'flat', numbering: 'none' }), root)
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso PDF/ }).click()
    await page.getByRole('link', { name: /01 Apostila/ }).click()

    const reader = page.getByRole('toolbar', { name: 'Leitor de PDF' })
    const pageBox = page.getByRole('textbox', { name: 'Página', exact: true })
    await expect(reader.getByText('de 3')).toBeVisible()
    await expect(page.locator('[data-page="1"] .textLayer span').first()).toBeAttached({ timeout: 20_000 })

    // Busca: vai para a página com o termo e marca o trecho
    await page.getByRole('textbox', { name: 'Buscar no PDF' }).fill('hospedeiro')
    await page.keyboard.press('Enter')
    await expect(pageBox).toHaveValue('2')
    await expect(reader.getByText('1 página')).toBeVisible()
    const hit = page.locator('[data-page="2"] .textLayer span.tk-hit').first()
    await expect(hit).toBeVisible()

    // Significado de uma palavra: dois cliques nela (sem IA configurada, a pessoa escreve)
    await page.locator('[data-page="2"] .textLayer span.tk-hit').first().dblclick({ position: { x: 12, y: 5 } })
    await page.getByRole('button', { name: 'Significado' }).click()
    const meaning = page.getByRole('form', { name: 'Minerar palavra' })
    await expect(meaning.locator('strong')).toHaveText(/\w+/)
    await meaning.getByRole('button', { name: 'Fechar' }).click()
    await page.evaluate(() => window.getSelection()?.removeAllRanges())

    // Selecionar o trecho e grifar
    const box = (await hit.boundingBox())!
    await page.mouse.move(box.x + 1, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Grifar em amarelo' }).click()
    await expect(page.locator('[data-page="2"] [data-highlight]')).toHaveCount(1)
    const lessonId = await page.evaluate(() => Number(location.hash.match(/lesson\/(\d+)/)![1]))
    const highlights = await page.evaluate((id) => window.api.pdf.highlights(id, null), lessonId)
    expect(highlights).toEqual([expect.objectContaining({ page: 2, color: 'yellow', text: expect.stringContaining('hospedeiro') })])

    // Anotação pelo painel: nasce na página aberta
    await page.getByRole('button', { name: /Anotar na página 2/ }).click()
    await page.getByRole('textbox', { name: 'Nova anotação' }).fill('Diferença para máquinas virtuais')
    await page.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(page.getByRole('button', { name: 'p. 2' })).toBeVisible()

    // Anotar sobre o grifo, reabrir para editar (sem criar outra) e excluir
    const clickMark = async () => {
      await page.locator('[data-page="2"] [data-highlight]').first().scrollIntoViewIfNeeded()
      // O aviso de rolagem chega no quadro seguinte e fecharia o menu recém-aberto (acontecia no CI, mais lento).
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      const mark = (await page.locator('[data-page="2"] [data-highlight]').first().boundingBox())!
      await page.mouse.click(mark.x + 4, mark.y + mark.height / 2)
    }
    await clickMark()
    await page.getByRole('button', { name: 'Anotar', exact: true }).click()
    await page.getByRole('textbox', { name: 'Comentário da anotação' }).fill('primeira ideia')
    // Negrito aparece na própria caixa, sem os asteriscos, e o que não foi salvo volta ao reabrir
    const editor = page.getByRole('textbox', { name: 'Comentário da anotação' })
    await editor.press('ControlOrMeta+a')
    await editor.press('ControlOrMeta+b')
    await expect(editor.locator('b')).toHaveText('primeira ideia')
    await expect(editor).toHaveText('primeira ideia')
    await editor.press('ControlOrMeta+b')
    await page.getByRole('button', { name: 'Salvar anotação' }).click()
    // Passar o mouse no grifo já mostra o comentário
    await expect(page.getByRole('button', { name: 'Salvar anotação' })).toHaveCount(0)
    // No CI, a caixa ainda está fechando e o grifo redesenhando: repete o movimento até a prévia aparecer.
    await expect(async () => {
      await page.mouse.move(0, 0)
      const hovered = (await page.locator('[data-page="2"] [data-highlight]').first().boundingBox())!
      await page.mouse.move(hovered.x + 6, hovered.y + hovered.height / 2)
      await expect(page.getByRole('tooltip')).toHaveText('primeira ideia', { timeout: 1000 })
    }).toPass()
    await clickMark()
    await page.getByRole('button', { name: 'Editar anotação' }).filter({ hasText: 'Editar anotação' }).click()
    // O que não foi salvo volta ao reabrir (clicar fora não apaga)
    await page.getByRole('textbox', { name: 'Comentário da anotação' }).fill('rascunho')
    await page.locator('[data-page="2"]').click({ position: { x: 5, y: 5 } })
    await clickMark()
    await page.getByRole('button', { name: 'Editar anotação' }).filter({ hasText: 'Editar anotação' }).click()
    await expect(page.getByRole('textbox', { name: 'Comentário da anotação' })).toHaveText('rascunho')
    await page.getByRole('textbox', { name: 'Comentário da anotação' }).fill('primeira ideia')
    const comment = page.getByRole('textbox', { name: 'Comentário da anotação' })
    await expect(comment).toHaveText('primeira ideia')
    await comment.fill('primeira ideia, ampliada')
    await page.getByRole('button', { name: 'Salvar anotação' }).click()
    const quoted = () => page.evaluate((id) => window.api.notes.list(id).then((l) => l.filter((n) => n.body.startsWith('>')).map((n) => n.body)), lessonId)
    await expect.poll(quoted).toEqual([expect.stringContaining('primeira ideia, ampliada')])

    // Outra cor, escolhida arrastando
    await clickMark()
    await page.getByRole('button', { name: 'Outra cor' }).click()
    await page.getByRole('slider', { name: 'Cor', exact: true }).fill('270')
    await page.getByRole('textbox', { name: 'Código hex da cor' }).fill('#8A2BE2')
    await page.getByRole('button', { name: 'Usar esta cor' }).click()
    await expect.poll(() => page.evaluate(() => window.api.pdf.allHighlights().then((l) => l[0].color))).toMatch(/^#[0-9a-f]{6}$/)

    await clickMark()
    await page.getByRole('button', { name: 'Editar anotação' }).filter({ hasText: 'Editar anotação' }).click()
    await page.getByRole('button', { name: 'Excluir anotação' }).filter({ hasText: 'Excluir anotação' }).click()
    await page.getByRole('button', { name: 'Confirmar exclusão' }).click()
    await expect.poll(quoted).toEqual([])

    // Destaques: o trecho aparece em Anotações e volta para a página dele
    await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Anotações' }).click()
    await page.getByRole('button', { name: 'Destaques' }).or(page.getByRole('radio', { name: 'Destaques' })).click()
    await expect(page.getByText('1 destaque')).toBeVisible()
    await page.getByRole('link', { name: /p\. 2$/ }).click()
    await expect(pageBox).toHaveValue('2')
    // Vai até o ponto: o grifo fica contornado e dentro da tela
    const marked = page.locator('[data-page="2"] [data-highlight]').first()
    await expect(marked).toHaveClass(/outline-accent/)
    await expect(marked).toBeInViewport()

    // Clicar no grifo: opções; remover
    // A página ainda pode estar rolando até o destaque: tenta de novo se o menu fechar no caminho.
    await expect(async () => {
      await clickMark()
      await page.getByRole('button', { name: 'Remover grifo' }).click({ timeout: 2000 })
      // Este trecho tem anotação: o app pergunta; aqui ela fica.
      const onlyMark = page.getByRole('button', { name: 'Só o grifo' })
      if (await onlyMark.isVisible()) await onlyMark.click({ timeout: 2000 })
    }).toPass()
    await expect(page.locator('[data-page="2"] [data-highlight]')).toHaveCount(0)

    // Chegar ao fim conclui a aula
    await page.locator('.tk-pdf').evaluate((el) => (el.scrollTop = el.scrollHeight))
    await expect(page.getByRole('button', { name: 'Concluída' })).toBeVisible()
    await expect(pageBox).toHaveValue('3')

    // Sair e voltar: reabre na última página lida
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso PDF/ }).click()
    await page.getByRole('link', { name: /01 Apostila/ }).click()
    await expect(pageBox).toHaveValue('3')

    // A anotação na página Anotações leva de volta à página dela
    await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Anotações' }).click()
    await page.getByRole('link', { name: 'p. 2' }).click()
    await expect(pageBox).toHaveValue('2')

    // Anexo PDF de uma aula de vídeo abre no leitor, com grifo próprio
    await page.getByRole('link', { name: /02 Aula/ }).click()
    await page.getByRole('tab', { name: /Anexos/ }).click()
    await page.getByRole('button', { name: '02 Aula.pdf', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '02 Aula.pdf' })
    await expect(dialog.getByText('de 2')).toBeVisible()
    await expect(dialog.locator('[data-page="1"] .textLayer span').first()).toBeAttached({ timeout: 20_000 })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

  } finally {
    // Os testes seguintes contam os cursos e anotações de antes
    if (courseId !== null) await page.evaluate((id) => window.api.courses.delete(id), courseId).catch(() => {})
    await app.close()
  }
})

test('backup e pacote: salva o banco, exporta baralho com anotações e importa ligado ao curso', async () => {
  const backupFile = join(workdir, 'backup.db')
  const packageFile = join(workdir, 'pacote.tramotak')
  const { app, page } = await launch()
  try {
    const stubDialogs = (save: string | null, open: string | null) =>
      app.evaluate(
        ({ dialog }, paths) => {
          dialog.showSaveDialog = (async () => (paths.save ? { canceled: false, filePath: paths.save } : { canceled: true })) as typeof dialog.showSaveDialog
          dialog.showOpenDialog = (async () => (paths.open ? { canceled: false, filePaths: [paths.open] } : { canceled: true, filePaths: [] })) as typeof dialog.showOpenDialog
        },
        { save, open }
      )

    await page.getByRole('link', { name: 'Configurações' }).click()
    await stubDialogs(backupFile, null)
    await page.getByRole('button', { name: 'Fazer backup agora' }).click()
    await expect(page.getByText(/Backup salvo/)).toBeVisible()

    // O arquivo salvo é reconhecido como backup restaurável
    await stubDialogs(null, backupFile)
    await page.getByRole('button', { name: 'Restaurar de um arquivo…' }).click()
    const restore = page.getByRole('dialog', { name: 'Restaurar backup' })
    await expect(restore.getByText(/\d+ cursos? · \d+ aulas/)).toBeVisible()
    await restore.getByRole('button', { name: 'Cancelar' }).click()

    // Exporta o baralho "Baralho da IA" (cartas ligadas à aula) e as anotações do curso
    await stubDialogs(packageFile, null)
    await page.getByRole('button', { name: 'Exportar pacote…' }).click()
    const exportDialog = page.getByRole('dialog', { name: 'Exportar pacote de estudo' })
    await exportDialog.getByRole('checkbox', { name: /Curso E2E · \d+ anotaç/ }).check()
    await exportDialog.getByRole('checkbox', { name: /Baralho da IA/ }).check()
    await exportDialog.getByRole('button', { name: /Exportar \(2\)/ }).click()
    await expect(page.getByText(/Pacote exportado/)).toBeVisible()

    await stubDialogs(null, packageFile)
    await page.getByRole('button', { name: 'Importar pacote…' }).click()
    const importDialog = page.getByRole('dialog', { name: 'Importar pacote de estudo' })
    await expect(importDialog.getByRole('combobox', { name: 'Curso local para Curso E2E' })).toHaveValue(/\d+/)
    await importDialog.getByRole('button', { name: 'Importar', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Pacote importado' }).getByText(/1 baralho com 1 carta/)).toBeVisible()

    const decks = await page.evaluate(() => window.api.decks.list())
    const copies = decks.filter((d) => d.title === 'Baralho da IA')
    expect(copies).toHaveLength(2)
    const imported = await page.evaluate((id) => window.api.decks.get(id), Math.max(...copies.map((d) => d.id)))
    expect(imported.cards[0]).toMatchObject({ front: 'O que a legenda diz?', lessonTitle: 'Boas-vindas' })
  } finally {
    await app.close()
  }
})

test('backup na pasta: grava ao escolher e ao fechar, restaura de lá, e abrir o app de novo só traz a janela', async () => {
  const folder = join(workdir, 'Drive', 'Tramotak')
  await mkdir(folder, { recursive: true })
  const autos = async () => (await readdir(folder)).filter((n) => n.startsWith('Tramotak-auto-'))
  const { app, page } = await launch()
  let closed = false
  try {
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
    }, folder)
    await page.getByRole('link', { name: 'Configurações' }).click()
    const box = page.getByLabel('Pasta de backup')
    await box.getByRole('button', { name: 'Escolher pasta…' }).click()
    await expect(page.getByText('Backup gravado na pasta')).toBeVisible()
    await expect(box.getByText(folder)).toBeVisible()
    await expect(box.getByText(/Último backup:/)).toBeVisible()
    expect(await autos()).toHaveLength(1)
    expect((await readdir(folder)).some((n) => n.endsWith('.partial'))).toBe(false)

    // Restaurar pela pasta (outro computador faria o mesmo): mostra o conteúdo do backup.
    await box.getByRole('button', { name: 'Restaurar' }).click()
    const restore = page.getByRole('dialog', { name: 'Restaurar backup' })
    await expect(restore.getByText(/\d+ cursos? · \d+ aulas/)).toBeVisible()
    await restore.getByRole('button', { name: 'Cancelar' }).click()

    // Segunda cópia do app sobre o mesmo perfil: sai sozinha e a primeira recebe o aviso.
    await app.evaluate(({ app }) => {
      app.on('second-instance', () => ((globalThis as { secondInstance?: number }).secondInstance = ((globalThis as { secondInstance?: number }).secondInstance ?? 0) + 1))
    })
    const exe = await app.evaluate(() => process.execPath)
    const args = ['.', `--user-data-dir=${userData}`]
    if (process.platform === 'linux' && process.env.CI) args.push('--no-sandbox')
    const second = spawn(exe, args, { stdio: 'ignore', env: { ...process.env, NODE_ENV: 'production' } })
    const code = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => (second.kill(), reject(new Error('A segunda cópia não saiu'))), 20_000)
      second.once('exit', (c) => (clearTimeout(timer), resolve(c)))
    })
    expect(code).toBe(0)
    await expect.poll(() => app.evaluate(() => (globalThis as { secondInstance?: number }).secondInstance ?? 0)).toBe(1)
    await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible()

    // Algo muda e o app fecha: grava de novo na pasta antes de sair.
    const [file] = await autos()
    const before = (await stat(join(folder, file))).mtimeMs
    await page.evaluate(() => window.api.decks.create({ title: 'Baralho do backup ao fechar' }))
    await page.waitForTimeout(1100)
    await app.close()
    closed = true
    const after = await autos()
    const newest = after.sort().at(-1)!
    expect((await stat(join(folder, newest))).mtimeMs).toBeGreaterThan(before)
    expect((await readdir(folder)).some((n) => n.endsWith('.partial'))).toBe(false)
  } finally {
    if (!closed) await app.close()
  }
  // Os testes seguintes compartilham o perfil: desliga a pasta para eles não gravarem nela ao fechar.
  const again = await launch()
  try {
    await again.page.evaluate(async () => {
      await window.api.backup.clearFolder()
      const deck = (await window.api.decks.list()).find((d) => d.title === 'Baralho do backup ao fechar')
      if (deck) await window.api.decks.delete(deck.id)
    })
  } finally {
    await again.app.close()
  }
})

test('aparência: estilo pronto e cor de destaque mudam a interface na hora e ficam salvos', async () => {
  const { app, page } = await launch()
  try {
    await page.getByRole('link', { name: 'Configurações' }).click()
    const root = page.locator('html')
    await expect(root).toHaveAttribute('data-theme', 'dark')

    await page.getByRole('radiogroup', { name: 'Estilos prontos' }).getByRole('radio', { name: /Leitura/ }).click()
    await expect(root).toHaveAttribute('data-theme', 'paper')
    await expect(root).toHaveAttribute('data-font', 'serif')
    expect(await root.evaluate((el) => el.style.fontSize)).toBe('18px')

    await page.getByRole('radiogroup', { name: 'Cor de destaque' }).getByRole('radio', { name: 'Verde' }).click()
    expect(await root.evaluate((el) => el.style.getPropertyValue('--accent'))).toBe('#03684c')
    await app.close()

    const second = await launch()
    const root2 = second.page.locator('html')
    await expect(root2).toHaveAttribute('data-theme', 'paper')
    expect(await root2.evaluate((el) => el.style.getPropertyValue('--accent'))).toBe('#03684c')
    // Encerrado à força (como quando o fechamento trava): a aparência vem do banco, não só do localStorage.
    await second.page.evaluate(() => localStorage.clear())
    await killApp(second.app.process())
    const third = await launch()
    const root3 = third.page.locator('html')
    await expect(root3).toHaveAttribute('data-theme', 'paper')
    await third.page.getByRole('link', { name: 'Configurações' }).click()
    await third.page.getByRole('button', { name: 'Voltar ao visual padrão' }).click()
    await expect(root3).toHaveAttribute('data-theme', 'dark')
    await third.app.close()
  } catch (error) {
    await app.close().catch(() => undefined)
    throw error
  }
})

test('pomodoro: começa pela barra superior, pausa, pula para a pausa, recomeça e as opções valem na hora', async () => {
  const { app, page } = await launch()
  try {
    await page.getByRole('button', { name: /Pomodoro/ }).click()
    const panel = page.getByRole('dialog', { name: 'Pomodoro' })
    await expect(panel.getByText('25:00')).toBeVisible()
    await panel.getByRole('button', { name: 'Começar foco' }).click()
    await expect(panel.getByText(/^24:5\d$/)).toBeVisible({ timeout: 5000 })
    await expect(page.getByRole('button', { name: /^Pomodoro: Foco, 24:5\d$/ })).toBeVisible()

    await panel.getByRole('button', { name: 'Pausar' }).click()
    await expect(panel.getByRole('button', { name: 'Continuar' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Pomodoro: Foco, 24:5\d \(pausado\)$/ })).toBeVisible()

    // Pular o foco vai para a pausa curta (sem contar o bloco); recomeçar volta ao primeiro foco
    await panel.getByRole('button', { name: 'Pular para a pausa' }).click()
    await expect(panel.getByText('Pausa curta')).toBeVisible()
    await expect(panel.getByText('05:00')).toBeVisible()
    await expect(panel.getByText(/Hoje: 0 blocos/)).toBeVisible()
    await panel.getByRole('button', { name: 'Recomeçar' }).click()
    await expect(panel.getByText('25:00')).toBeVisible()

    // Opções nas Configurações: foco de 50 min vale para o próximo bloco
    await panel.getByRole('link', { name: 'Ajustar' }).click()
    await expect(page.locator('#pomodoro')).toBeInViewport()
    await page.getByRole('radiogroup', { name: 'Foco' }).getByRole('radio', { name: '50 min' }).click()
    await expect.poll(() => page.evaluate(() => window.api.settings.get().then((s) => s.pomodoro.focusMinutes))).toBe(50)
    await page.getByRole('button', { name: /Pomodoro/ }).click()
    await expect(panel.getByText('50:00')).toBeVisible()

    await page.evaluate(async () => {
      const s = await window.api.settings.get()
      await window.api.settings.update({ pomodoro: { ...s.pomodoro, focusMinutes: 25 } })
    })
  } finally {
    await app.close()
  }
})

test('janela flutuante: abre pelo P, comanda o vídeo, passa para a próxima aula e volta ao app', async () => {
  const { app, page } = await launch()
  const lessons = await page.evaluate(async () => {
    const course = (await window.api.courses.list()).find((c) => c.title === 'Curso E2E')!
    return (await window.api.courses.get(course.id)).modules.flatMap((m) => m.lessons).map((l) => ({ id: l.id, title: l.title }))
  })
  const welcome = lessons.find((l) => l.title === 'Boas-vindas')!
  await page.evaluate((id) => (location.hash = `#/lesson/${id}`), welcome.id)
  const video = page.locator('video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 }).toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 1
  })

  const opened = app.waitForEvent('window')
  await page.keyboard.press('p')
  const pip = await opened
  await expect(page.getByText('Tocando na janela flutuante')).toBeVisible()
  const pipVideo = pip.locator('video')
  await expect.poll(() => pipVideo.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 }).toBeGreaterThan(0)
  expect(await pipVideo.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(1, 0)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isAlwaysOnTop()))).toBe(true)
  // A aula anterior é texto: não aparece como "aula anterior" na janela
  await expect(pip.getByRole('button', { name: /Aula anterior/ })).toHaveCount(0)

  // Tocar e avançar até o fim: aula concluída, contagem e a janela (e o app) passam para a próxima
  await pip.getByRole('button', { name: /Reproduzir/ }).click()
  await expect.poll(() => pipVideo.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(1.2)
  await pip.mouse.move(100, 60)
  await pip.getByRole('button', { name: /Avançar 10 s/ }).click()
  await expect(pip.getByText(/Próxima aula em/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Segunda aula' })).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('Tocando na janela flutuante')).toBeVisible()
  await expect.poll(() => pipVideo.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 10_000 }).toBeGreaterThan(0.5)

  // Voltar ao app: a janela fecha e o player daqui continua tocando
  await pip.mouse.move(120, 70)
  const closed = pip.waitForEvent('close')
  await pip.getByRole('button', { name: 'Voltar ao Tramotak' }).click()
  await closed
  await expect(page.getByText('Tocando na janela flutuante')).toHaveCount(0)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0.5)).toBe(true)

  // Pelo botão do player e de volta pelo app ("Trazer de volta para cá")
  await video.hover({ force: true })
  const reopened = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Janela flutuante' }).click()
  const pip2 = await reopened
  await expect(page.getByText('Tocando na janela flutuante')).toBeVisible()
  const closed2 = pip2.waitForEvent('close')
  await page.getByRole('button', { name: 'Trazer de volta para cá' }).click()
  await closed2
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true)

  // Preferências da janela nas configurações
  await page.getByRole('link', { name: 'Configurações' }).click()
  await page.getByRole('radiogroup', { name: 'Voltar/avançar' }).getByRole('radio', { name: '30 s' }).click()
  await expect.poll(() => page.evaluate(() => window.api.settings.get().then((s) => s.pip.seekStep))).toBe(30)
  await app.close()
})

test('primeira execução: introdução com curso de exemplo, primeiros passos no Início e remover o exemplo', async () => {
  const { page, app } = await launch()
  try {
    const decksBefore = (await page.evaluate(() => window.api.decks.list())).length
    // Quem já tem cursos não vê a introdução sozinha; dá para pedir de novo em Configurações → Sobre.
    await expect(page.getByRole('dialog', { name: 'Boas-vindas ao Tramotak' })).toBeHidden()
    await page.getByRole('link', { name: 'Configurações' }).click()
    await page.getByRole('button', { name: 'Ver a introdução de novo' }).click()

    const welcome = page.getByRole('dialog', { name: 'Boas-vindas ao Tramotak' })
    await expect(welcome).toBeVisible()
    await welcome.getByRole('radio', { name: '30 min' }).click()
    await welcome.getByRole('button', { name: 'Continuar' }).click()
    const course = page.getByRole('dialog', { name: 'Seu primeiro curso' })
    await course.getByRole('button', { name: 'Usar o curso de exemplo' }).click()
    await expect(course.getByText('Pronto: curso, baralho e banco de exemplo')).toBeVisible()
    await course.getByRole('button', { name: 'Continuar' }).click()
    await page.getByRole('dialog', { name: 'Inteligência artificial (opcional)' }).getByRole('button', { name: 'Começar a estudar' }).click()

    // Abre o curso de exemplo: 3 módulos, e o vídeo vem com legenda.
    await expect(page.getByRole('heading', { name: 'Como usar o Tramotak' })).toBeVisible()
    expect(await page.evaluate(() => window.api.settings.get().then((s) => s.dailyGoalMinutes))).toBe(30)
    const view = await page.evaluate(() => window.api.onboarding.get())
    const detail = await page.evaluate((id) => window.api.courses.get(id), view.sample!.courseId)
    expect(detail.lessonCount).toBe(8)
    const video = detail.modules[0].lessons.find((l) => l.kind === 'video')!
    const lesson = await page.evaluate((id) => window.api.lessons.get(id), video.id)
    expect(lesson.assets.some((a) => a.kind === 'subtitle')).toBe(true)
    const deck = await page.evaluate((id) => window.api.decks.get(id), view.sample!.deckId!)
    expect(deck.cards).toHaveLength(5)

    // Início: lista de primeiros passos. Os testes anteriores já fizeram tudo; sem IA, fica um passo pendente.
    const provider = await page.evaluate(() => window.api.settings.get().then((s) => s.aiProvider))
    await page.evaluate(() => window.api.settings.update({ aiProvider: 'none' }))
    await page.getByRole('link', { name: 'Início' }).click()
    const steps = page.getByRole('region', { name: 'Primeiros passos' })
    await expect(steps).toBeVisible()
    await expect(steps.getByText('Primeiros passos · 5 de 6')).toBeVisible()
    await expect(steps.getByRole('button', { name: /Importe um curso seu/ })).toBeDisabled()
    await steps.getByRole('button', { name: /Configure a IA/ }).click()
    await expect(page.getByRole('heading', { name: 'Inteligência artificial' })).toBeInViewport()
    await page.evaluate((p) => window.api.settings.update({ aiProvider: p }), provider)

    // Remover o exemplo devolve tudo como estava.
    await page.getByRole('link', { name: 'Configurações' }).click()
    await page.getByRole('button', { name: 'Remover o curso de exemplo' }).click()
    await page.getByRole('dialog', { name: 'Remover o curso de exemplo' }).getByRole('button', { name: 'Remover', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Adicionar o curso de exemplo' })).toBeVisible()
    expect((await page.evaluate(() => window.api.courses.list())).map((c) => c.title)).not.toContain('Como usar o Tramotak')
    expect((await page.evaluate(() => window.api.decks.list())).length).toBe(decksBefore)

    await page.evaluate(() => window.api.onboarding.dismiss())
    expect((await page.evaluate(() => window.api.onboarding.get())).steps).toBeNull()
    await page.evaluate(() => window.api.settings.update({ dailyGoalMinutes: 60 }))
  } finally {
    await app.close()
  }
})

test('relatar problema: erros registrados, diagnóstico sem dados pessoais, copiar, salvar e abrir o formulário', async () => {
  const { page, app } = await launch()
  const saved = join(workdir, 'diagnostico.txt')
  try {
    // Um pedido que falha (pasta inexistente) entra no registro com o canal.
    await page.evaluate((root) => window.api.courses.import({ path: `${root}/nao-existe`, title: '', structure: 'auto', numbering: 'dot' }).catch(() => {}), coursePath)
    await app.evaluate(({ dialog, shell }, path) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as typeof dialog.showSaveDialog
      ;(globalThis as { opened?: string[] }).opened = []
      shell.openExternal = (async (url: string) => void (globalThis as { opened?: string[] }).opened!.push(url)) as typeof shell.openExternal
    }, saved)

    await page.getByRole('link', { name: 'Configurações' }).click()
    await page.getByRole('button', { name: 'Relatar problema' }).click()
    const dialog = page.getByRole('dialog', { name: 'Relatar problema' })
    const text = dialog.getByLabel('Diagnóstico')
    await expect(text).toContainText('## Diagnóstico do Tramotak')
    await expect(text).toContainText('courses:import: Pasta não encontrada')
    const shown = (await text.textContent()) ?? ''
    // Nada de caminhos pessoais nem nomes de cursos.
    expect(shown).not.toContain(workdir)
    expect(shown).not.toContain('Curso E2E')
    expect(shown).toMatch(/- Banco: versão \d+/)

    await dialog.getByRole('button', { name: 'Copiar' }).click()
    await expect(page.getByText('Diagnóstico copiado')).toBeVisible()
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(shown)
    await dialog.getByRole('button', { name: 'Salvar arquivo…' }).click()
    await expect(page.getByText('Diagnóstico salvo')).toBeVisible()
    expect(await readFile(saved, 'utf8')).toBe(shown)
    await dialog.getByRole('button', { name: 'Abrir formulário no GitHub' }).click()
    await expect.poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened)).toEqual([
      expect.stringMatching(/^https:\/\/github\.com\/gabrielwaltrich\/Tramotak\/issues\/new\?template=problema\.yml&versao=\d+\.\d+\.\d+$/)
    ])
  } finally {
    await app.close()
  }
})

test('Início: capa personalizada no curso e exclusão pelo menu', async () => {
  const { app, page } = await launch()
  let firstClosed = false
  try {
    // Os testes dividem o mesmo perfil: importa uma cópia da pasta (a original já foi importada) e mexe só nela.
    const copy = join(workdir, 'Curso Capa')
    await cp(coursePath, copy, { recursive: true })
    await page.evaluate((path) => window.api.courses.import({ path, title: 'Curso Capa', structure: 'auto', numbering: 'dot' }), copy)
    await page.getByRole('link', { name: 'Início' }).click()
    const card = page.locator('article', { hasText: 'Curso Capa' })
    await expect(card).toBeVisible()
    await expect(card.locator('img')).toHaveCount(0) // sem capa: a gerada, com as iniciais

    // O seletor de arquivo nativo devolve direto o ícone do app (um PNG de verdade).
    const png = join(__dirname, '..', '..', 'resources', 'icons', '256x256.png')
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as typeof dialog.showOpenDialog
    }, png)
    await card.getByRole('button', { name: 'Ações de Curso Capa' }).click()
    await page.getByRole('menuitem', { name: 'Escolher capa…' }).click()
    await expect(card.locator('img')).toBeVisible()
    await expect.poll(() => card.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)

    // A capa vai no banco: continua depois de um reinício.
    await app.close()
    firstClosed = true
    const second = await launch()
    try {
      const again = second.page.locator('article', { hasText: 'Curso Capa' })
      await expect(again.locator('img')).toBeVisible()
      await again.getByRole('button', { name: 'Ações de Curso Capa' }).click()
      await second.page.getByRole('menuitem', { name: 'Remover capa' }).click()
      await expect(again.locator('img')).toHaveCount(0)

      // Excluir pelo Início, com confirmação.
      await again.getByRole('button', { name: 'Ações de Curso Capa' }).click()
      await second.page.getByRole('menuitem', { name: 'Excluir' }).click()
      const confirm = second.page.getByRole('dialog', { name: 'Excluir curso' })
      await expect(confirm).toContainText('Curso Capa')
      await confirm.getByRole('button', { name: 'Excluir' }).click()
      await expect(second.page.locator('article', { hasText: 'Curso Capa' })).toHaveCount(0)
      expect((await second.page.evaluate(() => window.api.courses.list())).map((c) => c.title)).not.toContain('Curso Capa')
    } finally {
      await second.app.close()
    }
  } finally {
    if (!firstClosed) await app.close()
  }
})

test('lixeira de anotações: o que se apaga pode ser restaurado', async () => {
  const { app, page } = await launch()
  const body = 'vai para a lixeira'
  await page.evaluate(async (text) => {
    const [course] = await window.api.courses.list()
    const id = (await window.api.courses.get(course.id)).resumeLessonId!
    await window.api.notes.delete((await window.api.notes.create({ lessonId: id, timestampSec: null, body: text })).id)
  }, body)
  await page.getByRole('link', { name: 'Anotações' }).click()
  await page.getByRole('button', { name: 'Lixeira' }).click()
  const row = page.getByRole('list', { name: 'Lixeira' }).getByRole('listitem').filter({ hasText: body })
  await row.getByRole('button', { name: 'Restaurar' }).click()
  await expect(row).toHaveCount(0)
  // Deixa como estava para os testes seguintes.
  await page.evaluate(async (text) => {
    for (const n of await window.api.notes.all()) if (n.body === text) await window.api.notes.delete(n.id)
    await window.api.notes.emptyTrash()
  }, body)
  await app.close()
})

test('favoritos no Início e ordem própria dos cursos', async () => {
  const { app, page } = await launch()
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    const star = page.getByRole('button', { name: /^Favoritar / }).first()
    await star.click()
    await expect(star).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: /^Mover / }).first().press('ArrowRight')
    await page.getByRole('link', { name: 'Início' }).click()
    await expect(page.getByRole('region', { name: 'Favoritos' }).getByRole('article')).toHaveCount(1)
    // Deixa como estava para os testes seguintes.
    await page.getByRole('region', { name: 'Favoritos' }).getByRole('button', { name: /^Favoritar / }).click()
    await expect(page.getByRole('region', { name: 'Favoritos' })).toHaveCount(0)
  await app.close()
})

test('exportar para o Anki: .apkg pela tela, texto com cabeçalhos, e o pacote volta pelo importador', async () => {
  const { page, app } = await launch()
  const apkg = join(workdir, 'export.apkg')
  const txt = join(workdir, 'export.txt')
  try {
    const decks = await page.evaluate(() => window.api.decks.list())
    const deck = decks.find((d) => d.total > 0 && decks.filter((o) => o.title === d.title).length === 1)!
    const stubSave = (path: string) =>
      app.evaluate(({ dialog }, p) => {
        dialog.showSaveDialog = (async () => ({ canceled: false, filePath: p })) as typeof dialog.showSaveDialog
      }, path)

    await page.getByRole('link', { name: 'Flashcards' }).click()
    await page.getByRole('button', { name: 'Exportar', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Exportar para o Anki' })
    await dialog.getByRole('button', { name: 'Desmarcar' }).click()
    await expect(dialog.getByRole('button', { name: /^Exportar \(0 cartas\)/ })).toBeDisabled()
    await dialog.getByRole('checkbox', { name: new RegExp(`^${deck.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d`) }).check()
    await expect(dialog.getByRole('checkbox', { name: 'Levar o agendamento e o histórico' })).toBeChecked()
    await stubSave(apkg)
    await dialog.getByRole('button', { name: /^Exportar \(/ }).click()
    await expect(page.getByText(/exportadas? de 1 baralho/)).toBeVisible()
    const bytes = await readFile(apkg)
    expect(bytes.subarray(0, 2).toString()).toBe('PK')

    // Texto: o agendamento não se aplica.
    await page.getByRole('button', { name: 'Exportar', exact: true }).click()
    await dialog.getByRole('radio', { name: 'Texto (.txt)' }).check()
    await expect(dialog.getByRole('checkbox', { name: 'Levar o agendamento e o histórico' })).toBeDisabled()
    await stubSave(txt)
    await dialog.getByRole('button', { name: /^Exportar \(/ }).click()
    await expect(dialog).toBeHidden()
    const text = await readFile(txt, 'utf8')
    expect(text.split('\n').slice(0, 2)).toEqual(['#separator:tab', '#html:true'])

    // O .apkg exportado volta pelo importador do app, com as mesmas cartas.
    await app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog
    }, apkg)
    const imported = await page.evaluate(() => window.api.decks.importFile())
    expect(imported?.imported).toBe(deck.total)
    await page.evaluate((id) => window.api.decks.delete(id), imported!.deckId)
  } finally {
    await app.close()
  }
})

test('ler junto: frases do texto do curso com o horário da legenda, clique para ouvir e ditado', async () => {
  const { writeFile } = await import('node:fs/promises')
  const module = join(coursePath, '01. Primeiro módulo')
  const srt = join(module, '01. Boas-vindas.pt-BR.srt')
  const original = await readFile(srt, 'utf8')
  await writeFile(srt, '1\n00:00:01,000 --> 00:00:04,000\nthe day of the ded.\n\n2\n00:00:05,000 --> 00:00:09,000\nthere are people everywhere.\n')
  const { createServer } = await import('node:http')
  let requests = 0
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const asked = JSON.parse(JSON.parse(body).messages.at(-1).content)
    // Clique numa palavra: a IA traduz só ela.
    if (asked.word) return res.end(JSON.stringify({ message: { content: JSON.stringify({ meaning: `${asked.word} em português` }) }, done: true }))
    const lines = Object.keys(asked.frases)
    const version = ++requests === 1 ? 'tradução' : 'nova tradução'
    // A primeira resposta demora, para o andamento aparecer (e sobreviver à troca de guia).
    if (requests === 1) await new Promise((resolve) => setTimeout(resolve, 2500))
    const content = JSON.stringify({ frases: Object.fromEntries(lines.map((n) => [n, `${version} ${n}`])), glossario: {} })
    res.end(JSON.stringify({ message: { content }, done: true }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  const { app, page } = await launch()
  try {
    await page.evaluate((url) => window.api.settings.update({ aiProvider: 'ollama', ollamaUrl: url, aiModels: { gemini: 'g', openrouter: 'o', ollama: 'modelo-teste', anthropic: 'a', openai: 'x' } }), `http://127.0.0.1:${port}`)
    await page.getByRole('link', { name: 'Meus Cursos' }).click()
    await page.getByRole('button', { name: /^Curso E2E/ }).click()
    await page.getByRole('link', { name: /Boas-vindas/ }).click()
    await page.getByRole('tab', { name: 'Ler junto' }).click()

    const panel = page.getByRole('tabpanel')
    const second = panel.getByRole('button', { name: /^there are people everywhere\./ })
    await second.click()
    await expect(second).toHaveAttribute('aria-current', 'true')
    const video = page.locator('video')
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(5)
    // Parado: o vídeo curto terminaria no meio do teste e passaria para a próxima aula.
    await video.evaluate((v: HTMLVideoElement) => v.pause())

    await panel.getByRole('button', { name: 'Tradução por IA' }).click()
    await expect(panel.getByRole('button', { name: 'Traduzindo… 0%' })).toBeDisabled()
    await page.getByRole('tab', { name: /^Anotações/ }).click()
    await page.getByRole('tab', { name: 'Ler junto' }).click()
    await expect(panel.getByText('0 de 2 frases.')).toBeVisible()
    await expect(panel.getByText('tradução 2', { exact: true })).toBeVisible()
    await panel.getByRole('button', { name: 'Refazer tradução' }).click()
    const redo = panel.getByRole('group', { name: 'Refazer tradução' })
    await expect(redo.getByRole('combobox', { name: 'Traduzir com' })).toHaveValue('ollama')
    await redo.getByRole('button', { name: 'Refazer', exact: true }).click()
    await expect(panel.getByText('nova tradução 2')).toBeVisible()

    // Só português, só o original ou os dois
    await panel.getByRole('button', { name: 'Só português' }).click()
    await expect(panel.getByRole('button', { name: /^nova tradução 2/ })).toBeVisible()
    await panel.getByRole('button', { name: 'Só original' }).click()
    await expect(panel.getByText('nova tradução 2')).toBeHidden()
    await panel.getByRole('button', { name: 'Os dois' }).click()

    // A tradução como legenda sobre o vídeo, escolhida no menu do player
    await page.getByRole('button', { name: 'Legendas' }).click()
    await page.getByRole('menuitemradio', { name: 'Português (tradução por IA)' }).click()
    await expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) =>
          Array.from(v.textTracks)
            .filter((t) => t.mode === 'showing')
            .flatMap((t) => Array.from(t.cues ?? []).map((c) => (c as VTTCue).text))
        )
      )
      .toContain('nova tradução 2')
    await page.getByRole('button', { name: 'Legendas' }).click()
    await page.getByRole('menuitemradio', { name: 'Desligadas' }).click()

    // Minerar: a carta leva a palavra, a frase e a tradução
    await panel.getByRole('button', { name: 'Minerar palavras' }).click()
    await panel.getByRole('button', { name: 'everywhere.' }).click()
    const form = panel.getByRole('form', { name: 'Minerar palavra' })
    await expect(form).toContainText('everywhere em português')
    await form.getByRole('textbox', { name: 'Meu significado' }).fill('em todo lugar')
    await form.getByRole('button', { name: 'Criar flashcard' }).click()
    await expect(page.getByText('Flashcard criado no baralho do curso')).toBeVisible()
    await expect(form).toBeHidden()

    // Palavra nova: guarda no Vocabulário
    await panel.getByRole('button', { name: 'people', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(form).toBeHidden()
    await panel.getByRole('button', { name: 'people', exact: true }).click()
    await form.getByRole('button', { name: 'Palavra nova' }).click()
    await expect(form).toBeHidden()
    await panel.getByRole('button', { name: 'Minerar palavras' }).click()
    const nav = page.getByRole('navigation', { name: 'Principal' })
    await nav.getByRole('link', { name: 'Vocabulário' }).click()
    await expect(page.getByText('1 palavra nova')).toBeVisible()
    await expect(page.getByText('(people em português)')).toBeVisible()
    // Abrir na aula leva direto a "Ler junto"
    await page.getByRole('link', { name: 'Abrir na aula' }).click()
    await expect(page.getByRole('tab', { name: 'Ler junto' })).toHaveAttribute('aria-selected', 'true')
    await page.goBack()
    await page.getByRole('button', { name: 'Já aprendi' }).click()
    await expect(page.getByText('0 palavras novas')).toBeVisible()
    await page.goBack()
    await page.getByRole('tab', { name: 'Ler junto' }).click()

    await second.click()
    await panel.getByRole('button', { name: 'Ditado' }).click()
    await panel.getByRole('textbox', { name: 'Ditado' }).fill('there are people')
    // Corrige enquanto se escreve; a palavra que falta fica escondida até pedir
    await expect(panel.getByRole('status')).toContainText('75%')
    await expect(panel.getByRole('status')).toContainText('3 de 4 palavras')
    await panel.getByRole('button', { name: /^Revelar palavra/ }).click()
    await expect(panel.getByRole('button', { name: 'Revelar todas' })).toBeHidden()
    // Treinar só um pedaço da frase: clica na primeira e na última palavra
    await panel.getByRole('button', { name: 'Escolher trecho' }).click()
    const picker = panel.getByRole('group', { name: 'Palavras da frase' })
    await picker.getByRole('button').nth(0).click()
    await picker.getByRole('button').nth(1).click()
    await expect(panel.getByText('Treinando 2 de 4 palavras')).toBeVisible()
    await panel.getByRole('textbox', { name: 'Ditado' }).fill('THERE ARE')
    await expect(panel.getByRole('status')).toContainText('100%')

    // Letra colada: substitui o texto transcrito e mantém os horários
    await panel.getByRole('button', { name: 'Ditado' }).click()
    await panel.getByRole('button', { name: 'Colar letra' }).click()
    await expect(panel.getByRole('link', { name: /letras\.mus\.br/ })).toHaveAttribute('href', /letras\.mus\.br\/\?q=Boas/)
    await panel.getByRole('textbox', { name: 'Letra ou texto' }).fill('The day of the dead\nThere are people everywhere')
    await panel.getByRole('button', { name: 'Usar este texto' }).click()
    await expect(panel.getByRole('button', { name: /^The day of the dead/ })).toBeEnabled()
    await expect(panel.getByRole('combobox', { name: 'Texto' })).toHaveValue(':pasted')

    // Guia Tradução: o português colado fica separado do inglês
    await page.getByRole('tab', { name: 'Tradução' }).click()
    await panel.getByRole('textbox', { name: 'Tradução' }).fill('O dia dos mortos\nHá gente em todo lugar')
    await panel.getByRole('button', { name: 'Salvar tradução' }).click()
    await expect(panel.getByText('Há gente em todo lugar')).toBeVisible()
    await page.getByRole('tab', { name: 'Ler junto' }).click()

    // Shadowing: ouve a frase, grava a repetição e confere. O microfone é de mentira (um tom gerado).
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const audio = new AudioContext()
        const tone = audio.createOscillator()
        const out = audio.createMediaStreamDestination()
        tone.connect(out)
        tone.start()
        return out.stream
      }
    })
    await panel.getByRole('button', { name: 'Shadowing' }).click()
    await panel.getByRole('button', { name: 'Começar' }).click()
    await expect(panel.getByRole('status')).toHaveText('Sua vez: clique em Gravar', { timeout: 20_000 })
    await panel.getByRole('button', { name: 'Gravar', exact: true }).click()
    // A gravação só para no clique.
    await page.waitForTimeout(1200)
    await panel.getByRole('button', { name: 'Parar gravação' }).click()
    await expect(panel.getByRole('button', { name: 'Gravar de novo' })).toBeVisible({ timeout: 20_000 })
    await expect(panel.getByRole('button', { name: 'Minha voz' })).toBeVisible()
    await panel.getByRole('button', { name: 'Conferir fala' }).click()
    await expect(panel.getByText(/baixe um modelo em Configurações/)).toBeVisible()
  } finally {
    await page.evaluate(() => window.api.settings.update({ aiProvider: 'none' })).catch(() => undefined)
    await app.close()
    server.close()
    await writeFile(srt, original)
  }
})

test('configurações: opções do sistema e cores próprias da legenda', async () => {
  const { app, page } = await launch()
  await page.getByRole('link', { name: 'Configurações' }).click()
  await expect(page.getByLabel('Iniciar o Tramotak junto com o computador')).not.toBeChecked()
  await expect(page.getByLabel(/continuar aberto na bandeja/)).not.toBeChecked()
  await page.getByRole('group', { name: 'Cor do texto' }).getByRole('button', { name: 'Verde' }).click()
  await page.getByRole('group', { name: 'Fundo' }).getByRole('button', { name: 'Sem fundo' }).click()
  await expect(page.getByTestId('subtitle-preview')).toHaveCSS('color', 'rgb(74, 222, 128)')
  await expect(page.getByTestId('subtitle-preview')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  expect(await page.evaluate(async () => (await window.api.settings.get()).subtitles)).toMatchObject({ color: '#4ade80', background: 'none' })
  await page.getByRole('group', { name: 'Cor do texto' }).getByRole('button', { name: 'Do estilo' }).click()
  await page.getByRole('group', { name: 'Fundo' }).getByRole('button', { name: 'Do estilo' }).click()
  await app.close()
})

test('acessibilidade: nenhuma violação séria (axe) nas telas principais', async () => {
  const { page, app } = await launch()
  try {
    const ids = await page.evaluate(async () => {
      const courses = await window.api.courses.list()
      const detail = await window.api.courses.get(courses[0].id)
      const decks = await window.api.decks.list()
      const banks = await window.api.banks.list()
      const lesson = detail.modules.flatMap((m: { lessons: { id: number }[] }) => m.lessons)[0]
      return { course: courses[0].id, lesson: lesson?.id, deck: decks[0]?.id, bank: banks[0]?.id }
    })
    const routes = ['/', '/courses', `/courses/${ids.course}`, `/lesson/${ids.lesson}`, '/flashcards', `/flashcards/${ids.deck}`,
      '/questions', `/questions/${ids.bank}`, '/words', '/notes', '/notebooks', '/mindmaps', '/planner', '/progress', '/ai', '/settings']
    const found: string[] = []
    for (const route of routes) {
      await page.evaluate((r) => { location.hash = '#' + r }, route)
      await page.waitForTimeout(500)
      // O Electron não cria abas novas, então o @axe-core/playwright não serve: o axe-core entra direto na página.
      await page.evaluate(axe.source)
      const result = await page.evaluate(
        () => (window as unknown as { axe: typeof axe }).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })
      )
      for (const v of result.violations) {
        found.push(`${route} [${v.impact}] ${v.id}: ${v.nodes.length}x ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
      }
    }
    console.log('AXE\n' + found.join('\n'))
    expect(found).toEqual([])
  } finally {
    await app.close()
  }
})
