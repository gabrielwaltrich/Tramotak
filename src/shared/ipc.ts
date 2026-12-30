/** Contratos de IPC compartilhados entre main, preload e renderer. */
import type { DeckDetail, DeckSummary, CardView, ImportResult, NewCard, StudyNext, DeckExportRequest, DeckExportResult } from './flashcards'
import type { DeckOptions, Rating } from './srs'
import type { CalendarDay, Task, TaskInput, TaskStatus } from './planner'
import type { PlanPreview, PlanSettings, StudyPlanView } from './studyPlan'
import type { DeletedNote, NoteEntry, SendNotesRequest, SendNotesResult } from './notes'
import type { HistoryEntry, HistoryFilter, ProgressData } from './progress'
import type { AttemptAnswerState, AttemptView, BankAnalytics, BankSummary, Exam, ExamSelection, ExamSettings } from './exams'
import type { Question, QuestionAnswer, QuestionInput } from './questions'
import type { NotebookDetail, NotebookSummary, Page } from './notebooks'
import type { MindMapData } from './mindmap'
import type { Compatibility, MediaJob, MediaJobKind, Transcript, WhisperModelId } from './media'
import type { TitleRules } from './titleRules'
import type { UpdateInfo } from './updates'
import type { LyricsResult } from './lyrics'
import type { SubtitleLook } from './subtitles'
import type { OnboardingView, SampleInfo } from './onboarding'
import type { DriveBackupEntry, DriveBackupStatus, DriveFolderEntry, DriveRoot, DriveStatus, SyncStatus } from './drive'
import type { BackupInfo, BackupListing, BackupPlace, FolderBackupStatus, ExportCatalog, ExportSelection, ImportRequest as PackageImportRequest, PackageImportResult, PackagePreview } from './backup'
import type { AiGenerateRequest, AiGenerateResponse, AiLink, AiModelInfo, AiModels, AiProvider, AiSource, AiSourceRef, ChatMaterialInfo, ChatMessage, ChatSendRequest, CourseChatMaterial, CourseChatSendRequest } from './ai'
import type { NewWord, SavedWord } from './words'
import type { AudioPdf, ReadAlong,
  SearchHit,
  DashboardData,
  Note,
  LessonView,
  ProgressUpdate,
  CourseDetail,
  CourseSummary,
  ImportRequest,
  Numbering,
  PreviewResponse,
  RevalidateResult,
  Structure
} from './course'
import type { Appearance } from './appearance'
import type { PipAppEvent, PipCommand, PipOpenRequest, PipSettings, PipStatus } from './pip'
import type { LessonReview, ReviewSettings, ReviewStatus } from './review'
import type { HighlightColor, HighlightEntry, NewHighlight, PdfHighlight } from './pdf'
import type { PomodoroSettings, PomodoroState } from './pomodoro'
import type { CourseGenerateProgress, CourseGenerateRequest, CourseMaterialSummary } from './courseGenerate'

export interface AppInfo {
  name: string
  version: string
  platform: NodeJS.Platform
  electron: string
  /** Pasta onde ficam o banco e as preferências do app. */
  dataPath: string
}

export interface AppSettings {
  dailyGoalMinutes: number
  /** Abrir o app junto com o computador. */
  openAtLogin: boolean
  /** Fechar a janela deixa o app rodando na bandeja do sistema. */
  closeToTray: boolean
  /** Quando abre junto com o computador, fica só na bandeja, sem mostrar a janela. */
  startInTray: boolean
  /** Notificações do sistema do Planner (blocos com horário e resumo do dia). */
  notificationsEnabled: boolean
  /** Antecedência do aviso de início de bloco, em minutos. */
  notifyLeadMinutes: 0 | 5 | 10 | 15
  /** Parâmetros do FFmpeg para a conversão completa de vídeos. */
  conversionArgs: string
  transcriptionProvider: 'none' | 'groq' | 'local' | 'builtin'
  /** Modelo do Whisper embutido. */
  builtinWhisperModel: WhisperModelId
  transcriptionModel: string
  /** Código ISO ("pt") ou vazio para o provedor detectar. */
  transcriptionLanguage: string
  /** Base de um servidor Whisper compatível com a API da OpenAI (…/v1). */
  localWhisperUrl: string
  /** Provedor de IA usado para gerar cartas, questões, resumos e mapas. */
  aiProvider: 'none' | AiProvider
  /** Modelo escolhido em cada provedor. */
  aiModels: AiModels
  /** Endereço do Ollama. */
  ollamaUrl: string
  /** Base de uma API compatível com a da OpenAI (…/v1). */
  openaiBaseUrl: string
  /** Backup automático diário na pasta do app (guarda os 7 mais recentes). */
  autoBackup: boolean
  /** Deixa a IA pesquisar na internet (gerar e conversar), nos provedores que permitem. */
  aiWebSearch: boolean
  /** Procurar atualizações sozinho (ao abrir e a cada 6 h). */
  autoUpdateCheck: boolean
  /** Receber também as versões beta (pré-lançamento). Desligado, só as estáveis. */
  betaUpdates: boolean
  /** Aparência (tema, cor, densidade…); null até a pessoa mudar algo. A janela guarda uma cópia no localStorage. */
  appearance: Appearance | null
  /** Aparência da legenda no vídeo. */
  subtitles: SubtitleLook
  /** Janela flutuante do player (opacidade, botões, posição…). */
  pip: PipSettings
  /** Revisão pós-aula: oferecer ao concluir e quantas perguntas. */
  review: ReviewSettings
  /** Pomodoro: durações, pausa longa, início automático e avisos. */
  pomodoro: PomodoroSettings
}

export type PomodoroCommand = 'start' | 'pause' | 'reset' | 'skip'

/** Estado do Pomodoro com as configurações e o relógio do processo principal (para a contagem na tela). */
export interface PomodoroView {
  state: PomodoroState
  settings: PomodoroSettings
  now: number
}

export const IPC = {
  appInfo: 'app:info',
  pickFolder: 'dialog:pickFolder',
  preview: 'scanner:preview',
  coursesImport: 'courses:import',
  coursesList: 'courses:list',
  coursesSetFavorite: 'courses:setFavorite',
  coursesSetOrder: 'courses:setOrder',
  coursesGet: 'courses:get',
  coursesUpdate: 'courses:update',
  coursesDelete: 'courses:delete',
  coursesRevalidate: 'courses:revalidate',
  lessonsGet: 'lessons:get',
  lessonsText: 'lessons:text',
  lessonsSetFavorite: 'lessons:setFavorite',
  lessonsSetDuration: 'lessons:setDuration',
  lessonsAudioPdf: 'lessons:audioPdf',
  lessonsSetAudioPdf: 'lessons:setAudioPdf',
  lessonsReadAlong: 'lessons:readAlong',
  lessonsSetReadAlongText: 'lessons:setReadAlongText',
  lessonsSetPastedText: 'lessons:setPastedText',
  lyricsSearch: 'lyrics:search',
  lessonsSetOnlineLyrics: 'lessons:setOnlineLyrics',
  lessonsSetPastedTranslation: 'lessons:setPastedTranslation',
  wordsList: 'words:list',
  wordsSave: 'words:save',
  wordsUpdate: 'words:update',
  wordsDelete: 'words:delete',
  aiTranslations: 'ai:translations',
  aiTranslate: 'ai:translate',
  aiTranslationProgress: 'ai:translationProgress',
  aiWordMeaning: 'ai:wordMeaning',
  progressSave: 'progress:save',
  progressSetCompleted: 'progress:setCompleted',
  filesOpenLesson: 'files:openLesson',
  filesOpenAsset: 'files:openAsset',
  filesShowLesson: 'files:showLesson',
  notesList: 'notes:list',
  notesCreate: 'notes:create',
  notesUpdate: 'notes:update',
  notesDelete: 'notes:delete',
  notesTrash: 'notes:trash',
  notesRestore: 'notes:restore',
  notesEmptyTrash: 'notes:emptyTrash',
  notesAll: 'notes:all',
  notesToNotebook: 'notes:toNotebook',
  notesExport: 'notes:export',
  dashboardGet: 'dashboard:get',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  filesOpenDataFolder: 'files:openDataFolder',
  searchQuery: 'search:query',
  decksList: 'decks:list',
  decksGet: 'decks:get',
  decksCreate: 'decks:create',
  decksUpdate: 'decks:update',
  decksDelete: 'decks:delete',
  decksForCourse: 'decks:forCourse',
  decksImport: 'decks:import',
  decksExport: 'decks:export',
  cardsCreate: 'cards:create',
  cardsUpdate: 'cards:update',
  cardsDelete: 'cards:delete',
  cardsReset: 'cards:reset',
  studyNext: 'study:next',
  studyAnswer: 'study:answer',
  navigate: 'app:navigate',
  tasksList: 'tasks:list',
  tasksCreate: 'tasks:create',
  tasksUpdate: 'tasks:update',
  tasksMove: 'tasks:move',
  tasksSetDone: 'tasks:setDone',
  tasksDelete: 'tasks:delete',
  tasksToday: 'tasks:today',
  calendarRange: 'calendar:range',
  plansList: 'plans:list',
  plansGet: 'plans:get',
  plansPreview: 'plans:preview',
  plansSave: 'plans:save',
  plansReplan: 'plans:replan',
  plansDelete: 'plans:delete',
  /** Evento: planos replanejados sozinhos (a interface recarrega as tarefas). */
  plansChanged: 'plans:changed',
  statsGet: 'stats:get',
  statsHistory: 'stats:history',
  banksList: 'banks:list',
  banksGet: 'banks:get',
  banksCreate: 'banks:create',
  banksUpdate: 'banks:update',
  banksDelete: 'banks:delete',
  banksImport: 'banks:import',
  banksExport: 'banks:export',
  banksTopics: 'banks:topics',
  banksAnalytics: 'banks:analytics',
  questionsList: 'questions:list',
  questionsCreate: 'questions:create',
  questionsUpdate: 'questions:update',
  questionsDelete: 'questions:delete',
  examsList: 'exams:list',
  examsCreate: 'exams:create',
  examsDelete: 'exams:delete',
  attemptsStart: 'attempts:start',
  attemptsGet: 'attempts:get',
  attemptsAnswer: 'attempts:answer',
  attemptsMark: 'attempts:mark',
  attemptsFocusLoss: 'attempts:focusLoss',
  attemptsSubmit: 'attempts:submit',
  attemptsGradeEssay: 'attempts:gradeEssay',
  attemptsDelete: 'attempts:delete',
  notebooksList: 'notebooks:list',
  notebooksGet: 'notebooks:get',
  notebooksCreate: 'notebooks:create',
  notebooksRename: 'notebooks:rename',
  notebooksDelete: 'notebooks:delete',
  notebooksPages: 'notebooks:pages',
  notebooksExportPdf: 'notebooks:exportPdf',
  pagesGet: 'pages:get',
  pagesCreate: 'pages:create',
  pagesSave: 'pages:save',
  pagesMove: 'pages:move',
  pagesDelete: 'pages:delete',
  mindmapsList: 'mindmaps:list',
  mindmapsGet: 'mindmaps:get',
  mindmapsCreate: 'mindmaps:create',
  mindmapsSave: 'mindmaps:save',
  mindmapsDelete: 'mindmaps:delete',
  mindmapsImport: 'mindmaps:import',
  filesSave: 'files:save',
  mediaJobs: 'media:jobs',
  mediaJobsChanged: 'media:jobsChanged',
  mediaEnqueue: 'media:enqueue',
  mediaCheckSpeech: 'media:checkSpeech',
  mediaCancel: 'media:cancel',
  mediaClearFinished: 'media:clearFinished',
  mediaProbe: 'media:probe',
  mediaCheckCourse: 'media:checkCourse',
  mediaRemoveConversion: 'media:removeConversion',
  mediaStorage: 'media:storage',
  transcriptGet: 'transcript:get',
  transcriptDelete: 'transcript:delete',
  secretsSetGroqKey: 'secrets:setGroqKey',
  secretsHasGroqKey: 'secrets:hasGroqKey',
  openFfmpegLicense: 'app:openFfmpegLicense',
  openLicense: 'app:openLicense',
  secretsSetAiKey: 'secrets:setAiKey',
  secretsAiKeys: 'secrets:aiKeys',
  aiModels: 'ai:models',
  aiSource: 'ai:source',
  aiGenerate: 'ai:generate',
  aiCancel: 'ai:cancel',
  aiOpenLink: 'ai:openLink',
  aiLoginOpenRouter: 'ai:loginOpenRouter',
  aiCancelLogin: 'ai:cancelLogin',
  aiOllamaStatus: 'ai:ollamaStatus',
  aiOllamaPull: 'ai:ollamaPull',
  aiOllamaPullCancel: 'ai:ollamaPullCancel',
  aiOllamaPullProgress: 'ai:ollamaPullProgress',
  coursesRelocate: 'courses:relocate',
  coursesPickCover: 'courses:pickCover',
  coursesRemoveCover: 'courses:removeCover',
  backupCreate: 'backup:create',
  backupList: 'backup:list',
  backupOpenFolder: 'backup:openFolder',
  backupInspectFile: 'backup:inspectFile',
  backupInspect: 'backup:inspect',
  backupRestore: 'backup:restore',
  backupChooseFolder: 'backup:chooseFolder',
  diagnosticsGet: 'diagnostics:get',
  diagnosticsCopy: 'diagnostics:copy',
  diagnosticsSave: 'diagnostics:save',
  diagnosticsOpenIssue: 'diagnostics:openIssue',
  diagnosticsLogError: 'diagnostics:logError',
  onboardingGet: 'onboarding:get',
  onboardingFinish: 'onboarding:finish',
  onboardingReopen: 'onboarding:reopen',
  onboardingDismiss: 'onboarding:dismiss',
  onboardingInstallSample: 'onboarding:installSample',
  onboardingRemoveSample: 'onboarding:removeSample',
  backupClearFolder: 'backup:clearFolder',
  backupFolderNow: 'backup:folderNow',
  driveStatus: 'drive:status',
  driveSetCredentials: 'drive:setCredentials',
  driveConnect: 'drive:connect',
  driveDisconnect: 'drive:disconnect',
  driveFolders: 'drive:folders',
  driveBackupStatus: 'drive:backupStatus',
  driveBackupSetEnabled: 'drive:backupSetEnabled',
  driveBackupNow: 'drive:backupNow',
  driveBackupList: 'drive:backupList',
  driveBackupInspect: 'drive:backupInspect',
  driveBackupRestore: 'drive:backupRestore',
  driveClearCache: 'drive:clearCache',
  syncStatus: 'sync:status',
  syncSetEnabled: 'sync:setEnabled',
  syncSetNickname: 'sync:setNickname',
  syncNow: 'sync:now',
  packageCatalog: 'package:catalog',
  packageExport: 'package:export',
  packageOpen: 'package:open',
  packageImport: 'package:import',
  pomodoroGet: 'pomodoro:get',
  pomodoroCommand: 'pomodoro:command',
  pomodoroState: 'pomodoro:state',
  pdfHighlights: 'pdf:highlights',
  pdfHighlightCreate: 'pdf:highlightCreate',
  pdfHighlightColor: 'pdf:highlightColor',
  pdfAllHighlights: 'pdf:allHighlights',
  pdfHighlightDelete: 'pdf:highlightDelete',
  reviewStatus: 'review:status',
  reviewGet: 'review:get',
  reviewGenerate: 'review:generate',
  reviewAnswer: 'review:answer',
  reviewCancel: 'review:cancel',
  aiCourseMaterial: 'ai:courseMaterial',
  aiCourseGenerate: 'ai:courseGenerate',
  aiCourseStatus: 'ai:courseStatus',
  aiCourseCancel: 'ai:courseCancel',
  aiCourseProgress: 'ai:courseProgress',
  courseChatGet: 'ai:courseChatGet',
  courseChatSend: 'ai:courseChatSend',
  courseChatCancel: 'ai:courseChatCancel',
  courseChatClear: 'ai:courseChatClear',
  courseChatDelta: 'ai:courseChatDelta',
  aiChatGet: 'ai:chatGet',
  aiChatSend: 'ai:chatSend',
  aiChatCancel: 'ai:chatCancel',
  aiChatClear: 'ai:chatClear',
  aiChatDelta: 'ai:chatDelta',
  coursesFillDurations: 'courses:fillDurations',
  coursesDurationsUpdated: 'courses:durationsUpdated',
  coursesSetTitleRules: 'courses:setTitleRules',
  mediaTranscribeCourse: 'media:transcribeCourse',
  whisperStatus: 'whisper:status',
  updatesInfo: 'updates:info',
  updatesCheck: 'updates:check',
  updatesInstall: 'updates:install',
  updatesOpenRelease: 'updates:openRelease',
  updatesInstallBeta: 'updates:installBeta',
  updatesState: 'updates:state',
  pipOpen: 'pip:open',
  pipClose: 'pip:close',
  pipCommand: 'pip:command',
  pipStatus: 'pip:status',
  pipEvent: 'pip:event',
  whisperDownload: 'whisper:download',
  whisperCancelDownload: 'whisper:cancelDownload',
  whisperDelete: 'whisper:delete',
  whisperProgress: 'whisper:progress',
  mediaCancelAll: 'media:cancelAll',
  mediaRetryFailed: 'media:retryFailed',
  aiSuggestTitleRules: 'ai:suggestTitleRules'
} as const

export interface OllamaPullState {
  model: string
  status: string
  fraction: number | null
  done: boolean
  error: string | null
}

export interface MindMapSummary {
  id: number
  title: string
  nodeCount: number
  updatedAt: number
}

export interface MindMapDoc extends MindMapSummary {
  data: MindMapData
}

export interface SaveFileRequest {
  title: string
  defaultName: string
  filters: { name: string; extensions: string[] }[]
  content: string
  encoding: 'utf8' | 'base64'
}

export interface QuestionImportResult {
  bankId: number
  bankTitle: string
  imported: number
  skipped: number
}

export interface LessonText {
  format: 'markdown' | 'html' | 'text'
  content: string
}

export interface TramotakApi {
  app: {
    info(): Promise<AppInfo>
    openDataFolder(): Promise<void>
    /** O processo principal pede para abrir uma rota (ex.: clique numa notificação). Devolve o "desinscrever". */
    onNavigate(callback: (path: string) => void): () => void
    openFfmpegLicense(): Promise<void>
    /** Abre o texto da licença do Tramotak (GPL-3.0). */
    openLicense(): Promise<void>
  }
  dashboard: {
    get(): Promise<DashboardData>
  }
  search: {
    /** Busca global em cursos, módulos, aulas, anotações e flashcards. */
    query(text: string): Promise<SearchHit[]>
  }
  decks: {
    list(): Promise<DeckSummary[]>
    get(id: number): Promise<DeckDetail>
    create(input: { title: string; description?: string; courseId?: number | null; options?: DeckOptions }): Promise<number>
    /** Sem `options`, mantém as opções atuais do baralho. */
    update(id: number, patch: { title: string; description: string; options?: DeckOptions }): Promise<void>
    delete(id: number): Promise<void>
    /** Baralho ligado ao curso (cria um com o nome do curso se não houver). */
    forCourse(courseId: number): Promise<number>
    /** Abre o seletor de arquivo e importa .apkg/.txt; `null` se cancelar. */
    importFile(): Promise<ImportResult | null>
    /** Exporta baralhos para o Anki (.apkg) ou texto, pelo "Salvar como". `null` se cancelar. */
    exportFile(request: DeckExportRequest): Promise<DeckExportResult | null>
  }
  cards: {
    create(input: NewCard): Promise<CardView>
    update(id: number, patch: { front: string; back: string }): Promise<CardView>
    delete(id: number): Promise<void>
    reset(id: number): Promise<void>
  }
  study: {
    next(deckId: number): Promise<StudyNext>
    answer(cardId: number, rating: Rating, durationMs: number): Promise<void>
  }
  tasks: {
    list(): Promise<Task[]>
    create(input: TaskInput): Promise<Task>
    update(id: number, input: TaskInput): Promise<Task>
    /** Arrastar e soltar: coluna e posição dentro dela. */
    move(id: number, status: TaskStatus, index: number): Promise<void>
    setDone(id: number, done: boolean): Promise<void>
    delete(id: number): Promise<void>
    today(): Promise<Task[]>
    calendar(from: string, to: string): Promise<CalendarDay[]>
  }
  plans: {
    list(): Promise<StudyPlanView[]>
    get(courseId: number): Promise<StudyPlanView | null>
    /** Calcula sem gravar; `start` é o primeiro dia ('AAAA-MM-DD', padrão hoje). */
    preview(courseId: number, settings: PlanSettings, start?: string): Promise<PlanPreview>
    /** Cria ou substitui o plano e refaz as tarefas pendentes dele no Planner. */
    save(courseId: number, settings: PlanSettings, start?: string): Promise<StudyPlanView>
    replan(courseId: number): Promise<StudyPlanView>
    delete(courseId: number): Promise<void>
    /** Planos replanejados sozinhos (virada do dia). Devolve o "desinscrever". */
    onChanged(callback: () => void): () => void
  }
  banks: {
    list(): Promise<BankSummary[]>
    get(id: number): Promise<BankSummary>
    create(input: { title: string; description?: string }): Promise<number>
    update(id: number, patch: { title: string; description: string }): Promise<void>
    delete(id: number): Promise<void>
    /** Abre o seletor e importa .json/.csv/.gift; `bankId` nulo cria um banco novo. `null` se cancelar. */
    importFile(bankId: number | null): Promise<QuestionImportResult | null>
    /** Abre "Salvar como"; o formato vem da extensão escolhida. Devolve o caminho ou `null`. */
    exportFile(bankId: number): Promise<string | null>
    topics(bankId: number): Promise<string[]>
    analytics(bankId: number): Promise<BankAnalytics>
  }
  questions: {
    list(bankId: number): Promise<Question[]>
    create(bankId: number, input: QuestionInput): Promise<Question>
    update(id: number, input: QuestionInput): Promise<Question>
    delete(id: number): Promise<void>
  }
  exams: {
    list(bankId: number): Promise<Exam[]>
    create(bankId: number, input: { title: string; settings?: Partial<ExamSettings>; selection: ExamSelection }): Promise<number>
    delete(id: number): Promise<void>
  }
  attempts: {
    /** Começa (ou retoma a tentativa aberta) e devolve o id. */
    start(examId: number): Promise<number>
    get(id: number): Promise<AttemptView>
    answer(id: number, questionId: number, answer: QuestionAnswer | null): Promise<AttemptAnswerState>
    mark(id: number, questionId: number, marked: boolean): Promise<void>
    focusLoss(id: number): Promise<number>
    submit(id: number): Promise<void>
    gradeEssay(id: number, questionId: number, correct: boolean): Promise<void>
    delete(id: number): Promise<void>
  }
  notebooks: {
    list(): Promise<NotebookSummary[]>
    get(id: number): Promise<NotebookDetail>
    create(title: string): Promise<number>
    rename(id: number, title: string): Promise<void>
    delete(id: number): Promise<void>
    /** Todas as páginas com conteúdo (leitura contínua e PDF). */
    pages(id: number): Promise<Page[]>
    /** Recebe o HTML pronto do caderno, imprime em PDF e abre "Salvar como". Devolve o caminho ou `null`. */
    exportPdf(id: number, html: string): Promise<string | null>
  }
  pages: {
    get(id: number): Promise<Page>
    create(notebookId: number): Promise<Page>
    save(id: number, input: { title: string; blocks: unknown }): Promise<number>
    move(id: number, index: number): Promise<void>
    delete(id: number): Promise<void>
  }
  mindmaps: {
    list(): Promise<MindMapSummary[]>
    get(id: number): Promise<MindMapDoc>
    create(title: string): Promise<number>
    save(id: number, input: { title: string; data: MindMapData }): Promise<number>
    delete(id: number): Promise<void>
    /** Abre um .json exportado e cria um mapa novo. `null` se cancelar. */
    importFile(): Promise<number | null>
  }
  files: {
    /** Abre no aplicativo padrão do sistema. */
    openLesson(id: number): Promise<void>
    openAsset(id: number): Promise<void>
    showLesson(id: number): Promise<void>
    /** "Salvar como" genérico. Devolve o caminho escolhido ou `null`. */
    save(request: SaveFileRequest): Promise<string | null>
  }
  media: {
    jobs(): Promise<MediaJob[]>
    /** Avisa quando a fila muda (progresso, conclusão). Devolve o "desinscrever". */
    onJobs(callback: (jobs: MediaJob[]) => void): () => void
    /** `language` (código ISO) vale só para esta transcrição; sem ele, o das Configurações. */
    enqueue(kind: MediaJobKind, lessonId: number, language?: string): Promise<MediaJob>
    /** O que foi dito na gravação (reconhecido no computador). */
    checkSpeech(audio: Uint8Array, language: string): Promise<string>
    cancel(id: number): Promise<void>
    clearFinished(): Promise<void>
    probe(lessonId: number): Promise<Compatibility & { converted: boolean }>
    checkCourse(courseId: number): Promise<{ checked: number; incompatible: { lessonId: number; title: string; reason: string; plan: string; hevcOnly?: boolean }[] }>
    removeConversion(lessonId: number): Promise<void>
    /** Aulas de vídeo do curso sem transcrição. */
    untranscribed(courseId: number): Promise<number>
    /** Põe na fila a transcrição de todas as aulas de vídeo do curso que ainda não têm. Devolve quantas entraram. */
    transcribeCourse(courseId: number): Promise<number>
    cancelAll(): Promise<void>
    /** Transcrição embutida: se o programa veio nesta instalação e quais modelos estão baixados. */
    whisperStatus(): Promise<{ available: boolean; installed: WhisperModelId[]; downloading: WhisperModelId | null }>
    whisperDownload(model: WhisperModelId): Promise<void>
    whisperCancelDownload(): Promise<void>
    whisperDelete(model: WhisperModelId): Promise<void>
    onWhisperProgress(callback: (p: { model: WhisperModelId; fraction: number; done: boolean; error: string | null }) => void): () => void
    retryFailed(): Promise<number>
    /** Espaço das cópias convertidas; com `clean`, apaga as que nenhuma aula usa. */
    storage(clean: boolean): Promise<{ files: number; bytes: number; removed: number }>
  }
  transcripts: {
    get(lessonId: number): Promise<Transcript | null>
    delete(lessonId: number): Promise<void>
  }
  secrets: {
    /** Guarda (cifrada pelo sistema) ou remove (`null`) a chave do Groq. Ela nunca volta para a interface. */
    setGroqKey(key: string | null): Promise<void>
    hasGroqKey(): Promise<boolean>
    /** Guarda ou remove (`null`) a chave de um provedor de IA. Ela nunca volta para a interface. */
    setAiKey(provider: AiProvider, key: string | null): Promise<void>
    /** Quais provedores têm chave salva. */
    aiKeys(): Promise<Record<AiProvider, boolean>>
  }
  ai: {
    /** Modelos disponíveis no provedor (testa a conexão e a chave). */
    models(provider: AiProvider): Promise<AiModelInfo[]>
    /** Junta o material de uma aula ou página de caderno. */
    source(ref: AiSourceRef): Promise<AiSource>
    /** Gera com o provedor configurado. Um pedido por vez. */
    generate(request: AiGenerateRequest): Promise<AiGenerateResponse>
    cancel(): Promise<void>
    /** Abre no navegador uma das páginas conhecidas (criar chave, baixar o Ollama). */
    openLink(link: AiLink): Promise<void>
    /** Login do OpenRouter pelo navegador; a chave da conta fica guardada cifrada. */
    loginOpenRouter(): Promise<void>
    cancelLogin(): Promise<void>
    ollamaStatus(): Promise<{ version: string | null }>
    /** Baixa um modelo no Ollama; o progresso chega por `onPullProgress`. */
    ollamaPull(model: string): Promise<void>
    ollamaPullCancel(): Promise<void>
    onPullProgress(callback: (p: OllamaPullState) => void): () => void
    /** Conversa salva da aula e o que ela tem como base (transcrição, legenda, texto). */
    chatGet(lessonId: number, includeNotes: boolean): Promise<{ messages: ChatMessage[]; material: ChatMaterialInfo }>
    /** Pergunta; o texto chega aos pedaços por `onChatDelta` e a resposta completa volta no fim. */
    chatSend(request: ChatSendRequest): Promise<ChatMessage>
    chatCancel(): Promise<void>
    chatClear(lessonId: number): Promise<void>
    onChatDelta(callback: (delta: { lessonId: number; text: string }) => void): () => void
    /** Aulas e material disponíveis para gerar do curso inteiro (ou dos módulos escolhidos). */
    courseMaterial(courseId: number, moduleIds: number[]): Promise<CourseMaterialSummary>
    /** Começa a gerar do curso, aula por aula, salvando direto; o andamento chega por `onCourseProgress`. */
    courseGenerate(request: CourseGenerateRequest): Promise<CourseGenerateProgress | null>
    /** Andamento da última geração do curso (ou `null`). */
    courseStatus(): Promise<CourseGenerateProgress | null>
    courseCancel(): Promise<void>
    onCourseProgress(callback: (progress: CourseGenerateProgress) => void): () => void
    /** Conversa sobre o curso inteiro; atualiza antes os trechos pesquisáveis das aulas (só o que mudou). */
    courseChatGet(courseId: number): Promise<{ messages: ChatMessage[]; material: CourseChatMaterial }>
    /** Pergunta sobre o curso: a IA sugere termos, a busca local escolhe trechos e a resposta chega por `onCourseChatDelta`. */
    courseChatSend(request: CourseChatSendRequest): Promise<ChatMessage>
    courseChatCancel(): Promise<void>
    courseChatClear(courseId: number): Promise<void>
    onCourseChatDelta(callback: (delta: { courseId: number; text: string }) => void): () => void
    /** Sugestão de regras de nomes para um curso, a partir de exemplos dos nomes e de um pedido opcional. */
    suggestTitleRules(courseId: number, request: string): Promise<TitleRules>
  }
  pomodoro: {
    get(): Promise<PomodoroView>
    command(cmd: PomodoroCommand): Promise<PomodoroView>
    /** Avisa a cada mudança (início, pausa, fim de fase). Devolve o "desinscrever". */
    onState(callback: (view: PomodoroView) => void): () => void
  }
  pdf: {
    /** Grifos do PDF da aula (`assetPath` nulo) ou de um anexo PDF dela. */
    highlights(lessonId: number, assetPath: string | null): Promise<PdfHighlight[]>
    createHighlight(input: NewHighlight): Promise<PdfHighlight>
    /** Todos os grifos, de todos os cursos, com aula e curso. */
    allHighlights(): Promise<HighlightEntry[]>
    setHighlightColor(id: number, color: HighlightColor): Promise<void>
    deleteHighlight(id: number): Promise<void>
  }
  review: {
    /** O que dá para oferecer nesta aula (IA, material, revisão salva). */
    status(lessonId: number): Promise<ReviewStatus>
    get(lessonId: number): Promise<LessonReview | null>
    /** Gera perguntas novas pela IA (substituem as anteriores). */
    generate(lessonId: number): Promise<LessonReview>
    /** Grava as respostas; com todas respondidas, a revisão termina com o acerto calculado. */
    answer(lessonId: number, answers: (QuestionAnswer | null)[]): Promise<LessonReview>
    cancel(): Promise<void>
  }
  backup: {
    /** "Salvar como" e cria um backup completo (sem as chaves de API). `null` se cancelar. */
    create(): Promise<{ path: string; bytes: number } | null>
    /** Backups da pasta do app e da pasta escolhida (com o estado do último envio). */
    list(): Promise<BackupListing>
    openFolder(): Promise<void>
    /** Escolhe um arquivo de backup e mostra o que tem nele. `null` se cancelar. */
    inspectFile(): Promise<BackupInfo | null>
    inspect(name: string, place?: BackupPlace): Promise<BackupInfo>
    /** Restaura (backup pelo nome, da pasta do app ou da escolhida, ou o arquivo inspecionado com `null`) e reinicia o app. */
    restore(name: string | null, place?: BackupPlace): Promise<{ relaunch: boolean }>
    /** Escolhe a pasta dos backups automáticos (seletor do sistema) e grava o primeiro. `null` se cancelar. */
    chooseFolder(): Promise<FolderBackupStatus | null>
    clearFolder(): Promise<FolderBackupStatus>
    /** Grava um backup na pasta escolhida agora. */
    folderNow(): Promise<FolderBackupStatus>
  }
  drive: {
    status(): Promise<DriveStatus>
    /** Guarda o Client ID e o segredo do projeto do Google Cloud (cifrados no cofre do sistema). */
    setCredentials(clientId: string, clientSecret: string): Promise<DriveStatus>
    /** Abre o navegador para autorizar e espera a volta. */
    connect(): Promise<DriveStatus>
    disconnect(): Promise<DriveStatus>
    /** Subpastas de uma pasta do Drive (`null` = a raiz de "Meu Drive" ou de "Compartilhados comigo"). */
    folders(parent: string | null, root: DriveRoot): Promise<DriveFolderEntry[]>
    backupStatus(): Promise<DriveBackupStatus>
    backupSetEnabled(enabled: boolean): Promise<DriveBackupStatus>
    backupNow(): Promise<DriveBackupStatus>
    backupList(): Promise<DriveBackupEntry[]>
    backupInspect(id: string): Promise<BackupInfo>
    backupRestore(id: string): Promise<{ relaunch: boolean }>
    /** Apaga as cópias locais de arquivos do Drive (voltam a ser baixadas quando precisar). */
    clearCache(): Promise<void>
  }
  sync: {
    status(): Promise<SyncStatus>
    /** Liga ou desliga a sincronização com outros dispositivos (liga e já faz a primeira rodada). */
    setEnabled(enabled: boolean): Promise<SyncStatus>
    setNickname(nickname: string): Promise<SyncStatus>
    now(): Promise<SyncStatus>
  }
  diagnostics: {
    /** Texto do diagnóstico já sem dados pessoais (o mesmo que vai ser copiado ou salvo). */
    get(): Promise<string>
    /** Copia o texto mostrado na prévia. */
    copy(text: string): Promise<void>
    /** "Salvar como" para o .txt com o texto mostrado. Devolve o caminho, ou `null` se cancelar. */
    save(text: string): Promise<string | null>
    /** Abre o formulário de problema no GitHub com a versão preenchida. */
    openIssue(): Promise<void>
    /** Registra um erro da interface. */
    logError(error: { message: string; stack?: string }): Promise<void>
  }
  onboarding: {
    /** Boas-vindas, lista de primeiros passos do Início e o curso de exemplo (se instalado). */
    get(): Promise<OnboardingView>
    /** Boas-vindas concluídas ou puladas. */
    finish(): Promise<void>
    /** Mostra as boas-vindas de novo (Configurações → Sobre). */
    reopen(): Promise<void>
    /** Esconde a lista de primeiros passos. */
    dismiss(): Promise<void>
    /** Importa o curso de exemplo com o baralho e o banco de questões dele. */
    installSample(): Promise<SampleInfo>
    removeSample(): Promise<void>
  }
  packages: {
    catalog(): Promise<ExportCatalog>
    /** Monta o pacote e abre "Salvar como". `null` se cancelar. */
    export(selection: ExportSelection): Promise<{ path: string; bytes: number } | null>
    /** Abre um pacote e devolve o resumo para confirmar. `null` se cancelar. */
    open(): Promise<PackagePreview | null>
    import(request: PackageImportRequest): Promise<PackageImportResult>
  }
  updates: {
    info(): Promise<UpdateInfo>
    check(): Promise<UpdateInfo>
    /** Reinicia instalando a versão já baixada. */
    install(): Promise<void>
    /** Abre a página da versão nova no navegador. */
    openRelease(): Promise<void>
    /** Baixa a versão beta oferecida, sem passar a receber as próximas sozinho. */
    installBeta(): Promise<void>
    onState(callback: (info: UpdateInfo) => void): () => void
  }
  /** Janela flutuante do player (fica por cima das outras janelas). */
  pip: {
    open(request: PipOpenRequest): Promise<PipStatus>
    close(): Promise<void>
    /** Tocar, pausar ou ir a um horário na janela aberta. */
    command(command: PipCommand): Promise<void>
    status(): Promise<PipStatus>
    onEvent(callback: (event: PipAppEvent) => void): () => void
  }
  /** Tela Progresso: estatísticas acumuladas e histórico. */
  stats: {
    get(): Promise<ProgressData>
    history(filter: HistoryFilter): Promise<HistoryEntry[]>
  }
  settings: {
    get(): Promise<AppSettings>
    update(patch: Partial<AppSettings>): Promise<AppSettings>
  }
  dialog: {
    /** Abre o seletor nativo de pasta; `null` se o usuário cancelar. */
    pickFolder(): Promise<string | null>
  }
  scanner: {
    preview(input: { path: string; structure: Structure; numbering: Numbering }): Promise<PreviewResponse>
  }
  courses: {
    import(input: ImportRequest): Promise<number>
    list(): Promise<CourseSummary[]>
    setFavorite(id: number, value: boolean): Promise<void>
    /** Ordem escolhida arrastando os cursos. */
    setOrder(ids: number[]): Promise<void>
    get(id: number): Promise<CourseDetail>
    update(id: number, patch: { title: string; description: string }): Promise<void>
    delete(id: number): Promise<void>
    revalidate(id: number, structure?: Structure): Promise<RevalidateResult>
    /** Guarda as regras de nomes do curso e recalcula os títulos. Devolve quantos mudaram. */
    setTitleRules(id: number, rules: TitleRules): Promise<number>
    /** Pede para medir agora as durações que faltam no curso (o processo principal já faz isso sozinho). */
    fillDurations(id: number): Promise<void>
    /** Avisa quando novas durações foram medidas. Devolve o "desinscrever". */
    onDurations(callback: (update: { courseId: number; filled: number; remaining: number; done: boolean }) => void): () => void
    /** Aponta o curso para outra pasta (ex.: depois de restaurar em outro computador). `null` se cancelar. */
    relocate(id: number): Promise<(RevalidateResult & { kept: number }) | null>
    /** Escolhe uma imagem para a capa do curso (reduzida e guardada no banco). `false` se cancelar. */
    pickCover(id: number): Promise<boolean>
    removeCover(id: number): Promise<void>
  }
  lessons: {
    get(id: number): Promise<LessonView>
    /** Conteúdo de uma aula de texto (.md, .html, .txt). */
    text(id: number): Promise<LessonText>
    setFavorite(id: number, value: boolean): Promise<void>
    setDuration(id: number, durationSec: number): Promise<void>
    /** PDF que acompanha uma aula de áudio e os que dá para escolher. */
    audioPdf(id: number): Promise<AudioPdf>
    /** `null` = nenhum. */
    setAudioPdf(id: number, relPath: string | null): Promise<void>
    /** Frases da aula com o horário em que são faladas. */
    readAlong(id: number): Promise<ReadAlong>
    /** `null` = usar a própria transcrição ou legenda. */
    setReadAlongText(id: number, relPath: string | null): Promise<void>
    /** Letra ou texto colado, alinhado com a transcrição; vazio apaga. */
    setPastedText(id: number, text: string): Promise<void>
    setPastedTranslation(id: number, text: string): Promise<void>
    /** Procura no lrclib.net; envia só o nome da música e do artista. */
    searchLyrics(track: string, artist: string): Promise<LyricsResult[]>
    setOnlineLyrics(id: number, text: string, synced: boolean): Promise<void>
    /** Traduções já guardadas, na ordem das frases (`null` = falta). */
    translations(id: number): Promise<(string | null)[]>
    /** Traduz pela IA as que faltam; `redo` refaz todas. `provider` troca de IA só neste pedido. */
    translate(id: number, redo?: boolean, provider?: AiProvider): Promise<(string | null)[]>
    /** Frases traduzidas e a traduzir da tradução em andamento desta aula (`null` = nenhuma). */
    translationProgress(id: number): Promise<{ done: number; total: number; provider: AiProvider } | null>
    /** Significado de uma palavra na frase, em português. */
    wordMeaning(word: string, sentence: string): Promise<string>
  }
  /** Vocabulário: as palavras novas guardadas. */
  words: {
    list(): Promise<SavedWord[]>
    save(word: NewWord): Promise<void>
    update(id: number, patch: { meaning?: string; learned?: boolean }): Promise<void>
    delete(id: number): Promise<void>
  }
  progress: {
    save(update: ProgressUpdate): Promise<void>
    setCompleted(id: number, value: boolean): Promise<void>
  }
  notes: {
    list(lessonId: number): Promise<Note[]>
    /** Em PDFs, `page` (e `assetPath` para um anexo) no lugar do horário. */
    create(input: { lessonId: number; timestampSec: number | null; body: string; page?: number | null; assetPath?: string | null }): Promise<Note>
    /** `timestampSec` troca o horário (só em anotação de vídeo). */
    update(id: number, body: string, timestampSec?: number): Promise<Note>
    delete(id: number): Promise<void>
    /** Lixeira: o que foi apagado e ainda pode voltar. */
    trash(): Promise<DeletedNote[]>
    restore(id: number): Promise<void>
    emptyTrash(): Promise<void>
    /** Todas as anotações (ou só as de um curso), com aula, módulos e curso. */
    all(courseId?: number | null): Promise<NoteEntry[]>
    /** Leva anotações para um caderno (novo ou existente, página nova ou no fim de uma existente). */
    toNotebook(request: SendNotesRequest): Promise<SendNotesResult>
    /** Salva Markdown num arquivo escolhido pela pessoa; devolve o caminho ou null se cancelar. */
    exportMarkdown(markdown: string, suggestedName: string): Promise<string | null>
  }
}
