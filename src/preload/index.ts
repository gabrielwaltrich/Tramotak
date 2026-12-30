import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type TramotakApi } from '@shared/ipc'

const api: TramotakApi = {
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo),
    openDataFolder: () => ipcRenderer.invoke(IPC.filesOpenDataFolder),
    onNavigate: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, path: unknown) => {
        if (typeof path === 'string' && path.startsWith('/')) callback(path)
      }
      ipcRenderer.on(IPC.navigate, listener)
      return () => ipcRenderer.removeListener(IPC.navigate, listener)
    },
    openFfmpegLicense: () => ipcRenderer.invoke(IPC.openFfmpegLicense),
    openLicense: () => ipcRenderer.invoke(IPC.openLicense)
  },
  media: {
    jobs: () => ipcRenderer.invoke(IPC.mediaJobs),
    onJobs: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, jobs: unknown) => Array.isArray(jobs) && callback(jobs)
      ipcRenderer.on(IPC.mediaJobsChanged, listener)
      return () => ipcRenderer.removeListener(IPC.mediaJobsChanged, listener)
    },
    enqueue: (kind, lessonId, language) => ipcRenderer.invoke(IPC.mediaEnqueue, kind, lessonId, language),
    checkSpeech: (audio, language) => ipcRenderer.invoke(IPC.mediaCheckSpeech, audio, language),
    cancel: (id) => ipcRenderer.invoke(IPC.mediaCancel, id),
    clearFinished: () => ipcRenderer.invoke(IPC.mediaClearFinished),
    probe: (lessonId) => ipcRenderer.invoke(IPC.mediaProbe, lessonId),
    checkCourse: (courseId) => ipcRenderer.invoke(IPC.mediaCheckCourse, courseId),
    removeConversion: (lessonId) => ipcRenderer.invoke(IPC.mediaRemoveConversion, lessonId),
    storage: (clean) => ipcRenderer.invoke(IPC.mediaStorage, clean),
    untranscribed: (courseId) => ipcRenderer.invoke(IPC.mediaTranscribeCourse, courseId, true),
    transcribeCourse: (courseId) => ipcRenderer.invoke(IPC.mediaTranscribeCourse, courseId, false),
    cancelAll: () => ipcRenderer.invoke(IPC.mediaCancelAll),
    whisperStatus: () => ipcRenderer.invoke(IPC.whisperStatus),
    whisperDownload: (model) => ipcRenderer.invoke(IPC.whisperDownload, model),
    whisperCancelDownload: () => ipcRenderer.invoke(IPC.whisperCancelDownload),
    whisperDelete: (model) => ipcRenderer.invoke(IPC.whisperDelete, model),
    onWhisperProgress: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, p: unknown) => p && typeof p === 'object' && callback(p as never)
      ipcRenderer.on(IPC.whisperProgress, listener)
      return () => ipcRenderer.removeListener(IPC.whisperProgress, listener)
    },
    retryFailed: () => ipcRenderer.invoke(IPC.mediaRetryFailed)
  },
  transcripts: {
    get: (lessonId) => ipcRenderer.invoke(IPC.transcriptGet, lessonId),
    delete: (lessonId) => ipcRenderer.invoke(IPC.transcriptDelete, lessonId)
  },
  secrets: {
    setGroqKey: (key) => ipcRenderer.invoke(IPC.secretsSetGroqKey, key),
    hasGroqKey: () => ipcRenderer.invoke(IPC.secretsHasGroqKey),
    setAiKey: (provider, key) => ipcRenderer.invoke(IPC.secretsSetAiKey, provider, key),
    aiKeys: () => ipcRenderer.invoke(IPC.secretsAiKeys)
  },
  ai: {
    models: (provider) => ipcRenderer.invoke(IPC.aiModels, provider),
    source: (ref) => ipcRenderer.invoke(IPC.aiSource, ref),
    generate: (request) => ipcRenderer.invoke(IPC.aiGenerate, request),
    cancel: () => ipcRenderer.invoke(IPC.aiCancel),
    openLink: (link) => ipcRenderer.invoke(IPC.aiOpenLink, link),
    loginOpenRouter: () => ipcRenderer.invoke(IPC.aiLoginOpenRouter),
    cancelLogin: () => ipcRenderer.invoke(IPC.aiCancelLogin),
    ollamaStatus: () => ipcRenderer.invoke(IPC.aiOllamaStatus),
    ollamaPull: (model) => ipcRenderer.invoke(IPC.aiOllamaPull, model),
    ollamaPullCancel: () => ipcRenderer.invoke(IPC.aiOllamaPullCancel),
    chatGet: (lessonId, includeNotes) => ipcRenderer.invoke(IPC.aiChatGet, lessonId, includeNotes),
    chatSend: (request) => ipcRenderer.invoke(IPC.aiChatSend, request),
    chatCancel: () => ipcRenderer.invoke(IPC.aiChatCancel),
    chatClear: (lessonId) => ipcRenderer.invoke(IPC.aiChatClear, lessonId),
    courseMaterial: (courseId, moduleIds) => ipcRenderer.invoke(IPC.aiCourseMaterial, courseId, moduleIds),
    courseGenerate: (request) => ipcRenderer.invoke(IPC.aiCourseGenerate, request),
    courseStatus: () => ipcRenderer.invoke(IPC.aiCourseStatus),
    courseCancel: () => ipcRenderer.invoke(IPC.aiCourseCancel),
    onCourseProgress: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, p: unknown) => p && typeof p === 'object' && callback(p as never)
      ipcRenderer.on(IPC.aiCourseProgress, listener)
      return () => ipcRenderer.removeListener(IPC.aiCourseProgress, listener)
    },
    courseChatGet: (courseId) => ipcRenderer.invoke(IPC.courseChatGet, courseId),
    courseChatSend: (request) => ipcRenderer.invoke(IPC.courseChatSend, request),
    courseChatCancel: () => ipcRenderer.invoke(IPC.courseChatCancel),
    courseChatClear: (courseId) => ipcRenderer.invoke(IPC.courseChatClear, courseId),
    onCourseChatDelta: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, delta: unknown) => delta && typeof delta === 'object' && callback(delta as never)
      ipcRenderer.on(IPC.courseChatDelta, listener)
      return () => ipcRenderer.removeListener(IPC.courseChatDelta, listener)
    },
    suggestTitleRules: (courseId, request) => ipcRenderer.invoke(IPC.aiSuggestTitleRules, courseId, request),
    onChatDelta: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, delta: unknown) => delta && typeof delta === 'object' && callback(delta as never)
      ipcRenderer.on(IPC.aiChatDelta, listener)
      return () => ipcRenderer.removeListener(IPC.aiChatDelta, listener)
    },
    onPullProgress: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, state: unknown) => state && typeof state === 'object' && callback(state as never)
      ipcRenderer.on(IPC.aiOllamaPullProgress, listener)
      return () => ipcRenderer.removeListener(IPC.aiOllamaPullProgress, listener)
    }
  },
  pomodoro: {
    get: () => ipcRenderer.invoke(IPC.pomodoroGet),
    command: (cmd) => ipcRenderer.invoke(IPC.pomodoroCommand, cmd),
    onState: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, view: unknown) => view && typeof view === 'object' && callback(view as never)
      ipcRenderer.on(IPC.pomodoroState, listener)
      return () => ipcRenderer.removeListener(IPC.pomodoroState, listener)
    }
  },
  pdf: {
    highlights: (lessonId, assetPath) => ipcRenderer.invoke(IPC.pdfHighlights, lessonId, assetPath),
    createHighlight: (input) => ipcRenderer.invoke(IPC.pdfHighlightCreate, input),
    allHighlights: () => ipcRenderer.invoke(IPC.pdfAllHighlights),
    setHighlightColor: (id, color) => ipcRenderer.invoke(IPC.pdfHighlightColor, id, color),
    deleteHighlight: (id) => ipcRenderer.invoke(IPC.pdfHighlightDelete, id)
  },
  review: {
    status: (lessonId) => ipcRenderer.invoke(IPC.reviewStatus, lessonId),
    get: (lessonId) => ipcRenderer.invoke(IPC.reviewGet, lessonId),
    generate: (lessonId) => ipcRenderer.invoke(IPC.reviewGenerate, lessonId),
    answer: (lessonId, answers) => ipcRenderer.invoke(IPC.reviewAnswer, lessonId, answers),
    cancel: () => ipcRenderer.invoke(IPC.reviewCancel)
  },
  dashboard: {
    get: () => ipcRenderer.invoke(IPC.dashboardGet)
  },
  search: {
    query: (text) => ipcRenderer.invoke(IPC.searchQuery, text)
  },
  decks: {
    list: () => ipcRenderer.invoke(IPC.decksList),
    get: (id) => ipcRenderer.invoke(IPC.decksGet, id),
    create: (input) => ipcRenderer.invoke(IPC.decksCreate, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.decksUpdate, id, patch),
    delete: (id) => ipcRenderer.invoke(IPC.decksDelete, id),
    forCourse: (courseId) => ipcRenderer.invoke(IPC.decksForCourse, courseId),
    importFile: () => ipcRenderer.invoke(IPC.decksImport),
    exportFile: (request) => ipcRenderer.invoke(IPC.decksExport, request)
  },
  cards: {
    create: (input) => ipcRenderer.invoke(IPC.cardsCreate, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.cardsUpdate, id, patch),
    delete: (id) => ipcRenderer.invoke(IPC.cardsDelete, id),
    reset: (id) => ipcRenderer.invoke(IPC.cardsReset, id)
  },
  study: {
    next: (deckId) => ipcRenderer.invoke(IPC.studyNext, deckId),
    answer: (cardId, rating, durationMs) => ipcRenderer.invoke(IPC.studyAnswer, cardId, rating, durationMs)
  },
  tasks: {
    list: () => ipcRenderer.invoke(IPC.tasksList),
    create: (input) => ipcRenderer.invoke(IPC.tasksCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.tasksUpdate, id, input),
    move: (id, status, index) => ipcRenderer.invoke(IPC.tasksMove, id, status, index),
    setDone: (id, done) => ipcRenderer.invoke(IPC.tasksSetDone, id, done),
    delete: (id) => ipcRenderer.invoke(IPC.tasksDelete, id),
    today: () => ipcRenderer.invoke(IPC.tasksToday),
    calendar: (from, to) => ipcRenderer.invoke(IPC.calendarRange, from, to)
  },
  plans: {
    list: () => ipcRenderer.invoke(IPC.plansList),
    get: (courseId) => ipcRenderer.invoke(IPC.plansGet, courseId),
    preview: (courseId, settings, start) => ipcRenderer.invoke(IPC.plansPreview, courseId, settings, start),
    save: (courseId, settings, start) => ipcRenderer.invoke(IPC.plansSave, courseId, settings, start),
    replan: (courseId) => ipcRenderer.invoke(IPC.plansReplan, courseId),
    delete: (courseId) => ipcRenderer.invoke(IPC.plansDelete, courseId),
    onChanged: (callback) => {
      const listener = () => callback()
      ipcRenderer.on(IPC.plansChanged, listener)
      return () => ipcRenderer.removeListener(IPC.plansChanged, listener)
    }
  },
  banks: {
    list: () => ipcRenderer.invoke(IPC.banksList),
    get: (id) => ipcRenderer.invoke(IPC.banksGet, id),
    create: (input) => ipcRenderer.invoke(IPC.banksCreate, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.banksUpdate, id, patch),
    delete: (id) => ipcRenderer.invoke(IPC.banksDelete, id),
    importFile: (bankId) => ipcRenderer.invoke(IPC.banksImport, bankId),
    exportFile: (bankId) => ipcRenderer.invoke(IPC.banksExport, bankId),
    topics: (bankId) => ipcRenderer.invoke(IPC.banksTopics, bankId),
    analytics: (bankId) => ipcRenderer.invoke(IPC.banksAnalytics, bankId)
  },
  questions: {
    list: (bankId) => ipcRenderer.invoke(IPC.questionsList, bankId),
    create: (bankId, input) => ipcRenderer.invoke(IPC.questionsCreate, bankId, input),
    update: (id, input) => ipcRenderer.invoke(IPC.questionsUpdate, id, input),
    delete: (id) => ipcRenderer.invoke(IPC.questionsDelete, id)
  },
  exams: {
    list: (bankId) => ipcRenderer.invoke(IPC.examsList, bankId),
    create: (bankId, input) => ipcRenderer.invoke(IPC.examsCreate, bankId, input),
    delete: (id) => ipcRenderer.invoke(IPC.examsDelete, id)
  },
  attempts: {
    start: (examId) => ipcRenderer.invoke(IPC.attemptsStart, examId),
    get: (id) => ipcRenderer.invoke(IPC.attemptsGet, id),
    answer: (id, questionId, answer) => ipcRenderer.invoke(IPC.attemptsAnswer, id, questionId, answer),
    mark: (id, questionId, marked) => ipcRenderer.invoke(IPC.attemptsMark, id, questionId, marked),
    focusLoss: (id) => ipcRenderer.invoke(IPC.attemptsFocusLoss, id),
    submit: (id) => ipcRenderer.invoke(IPC.attemptsSubmit, id),
    gradeEssay: (id, questionId, correct) => ipcRenderer.invoke(IPC.attemptsGradeEssay, id, questionId, correct),
    delete: (id) => ipcRenderer.invoke(IPC.attemptsDelete, id)
  },
  stats: {
    get: () => ipcRenderer.invoke(IPC.statsGet),
    history: (filter) => ipcRenderer.invoke(IPC.statsHistory, filter)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch)
  },
  dialog: {
    pickFolder: () => ipcRenderer.invoke(IPC.pickFolder)
  },
  scanner: {
    preview: (input) => ipcRenderer.invoke(IPC.preview, input)
  },
  courses: {
    import: (input) => ipcRenderer.invoke(IPC.coursesImport, input),
    list: () => ipcRenderer.invoke(IPC.coursesList),
    setFavorite: (id, value) => ipcRenderer.invoke(IPC.coursesSetFavorite, id, value),
    setOrder: (ids) => ipcRenderer.invoke(IPC.coursesSetOrder, ids),
    get: (id) => ipcRenderer.invoke(IPC.coursesGet, id),
    update: (id, patch) => ipcRenderer.invoke(IPC.coursesUpdate, id, patch),
    delete: (id) => ipcRenderer.invoke(IPC.coursesDelete, id),
    revalidate: (id, structure) => ipcRenderer.invoke(IPC.coursesRevalidate, id, structure),
    relocate: (id) => ipcRenderer.invoke(IPC.coursesRelocate, id),
    pickCover: (id) => ipcRenderer.invoke(IPC.coursesPickCover, id),
    removeCover: (id) => ipcRenderer.invoke(IPC.coursesRemoveCover, id),
    fillDurations: (id) => ipcRenderer.invoke(IPC.coursesFillDurations, id),
    setTitleRules: (id, rules) => ipcRenderer.invoke(IPC.coursesSetTitleRules, id, rules),
    onDurations: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, update: unknown) => update && typeof update === 'object' && callback(update as never)
      ipcRenderer.on(IPC.coursesDurationsUpdated, listener)
      return () => ipcRenderer.removeListener(IPC.coursesDurationsUpdated, listener)
    }
  },
  updates: {
    info: () => ipcRenderer.invoke(IPC.updatesInfo),
    check: () => ipcRenderer.invoke(IPC.updatesCheck),
    install: () => ipcRenderer.invoke(IPC.updatesInstall),
    openRelease: () => ipcRenderer.invoke(IPC.updatesOpenRelease),
    installBeta: () => ipcRenderer.invoke(IPC.updatesInstallBeta),
    onState: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, info: unknown) => info && typeof info === 'object' && callback(info as never)
      ipcRenderer.on(IPC.updatesState, listener)
      return () => ipcRenderer.removeListener(IPC.updatesState, listener)
    }
  },
  pip: {
    open: (request) => ipcRenderer.invoke(IPC.pipOpen, request),
    close: () => ipcRenderer.invoke(IPC.pipClose),
    command: (command) => ipcRenderer.invoke(IPC.pipCommand, command),
    status: () => ipcRenderer.invoke(IPC.pipStatus),
    onEvent: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, e: unknown) => e && typeof e === 'object' && callback(e as never)
      ipcRenderer.on(IPC.pipEvent, listener)
      return () => ipcRenderer.removeListener(IPC.pipEvent, listener)
    }
  },
  diagnostics: {
    get: () => ipcRenderer.invoke(IPC.diagnosticsGet),
    copy: (text) => ipcRenderer.invoke(IPC.diagnosticsCopy, text),
    save: (text) => ipcRenderer.invoke(IPC.diagnosticsSave, text),
    openIssue: () => ipcRenderer.invoke(IPC.diagnosticsOpenIssue),
    logError: (error) => ipcRenderer.invoke(IPC.diagnosticsLogError, error)
  },
  onboarding: {
    get: () => ipcRenderer.invoke(IPC.onboardingGet),
    finish: () => ipcRenderer.invoke(IPC.onboardingFinish),
    reopen: () => ipcRenderer.invoke(IPC.onboardingReopen),
    dismiss: () => ipcRenderer.invoke(IPC.onboardingDismiss),
    installSample: () => ipcRenderer.invoke(IPC.onboardingInstallSample),
    removeSample: () => ipcRenderer.invoke(IPC.onboardingRemoveSample)
  },
  backup: {
    create: () => ipcRenderer.invoke(IPC.backupCreate),
    list: () => ipcRenderer.invoke(IPC.backupList),
    openFolder: () => ipcRenderer.invoke(IPC.backupOpenFolder),
    inspectFile: () => ipcRenderer.invoke(IPC.backupInspectFile),
    inspect: (name, place) => ipcRenderer.invoke(IPC.backupInspect, name, place),
    restore: (name, place) => ipcRenderer.invoke(IPC.backupRestore, name, place),
    chooseFolder: () => ipcRenderer.invoke(IPC.backupChooseFolder),
    clearFolder: () => ipcRenderer.invoke(IPC.backupClearFolder),
    folderNow: () => ipcRenderer.invoke(IPC.backupFolderNow)
  },
  drive: {
    status: () => ipcRenderer.invoke(IPC.driveStatus),
    setCredentials: (clientId, clientSecret) => ipcRenderer.invoke(IPC.driveSetCredentials, clientId, clientSecret),
    connect: () => ipcRenderer.invoke(IPC.driveConnect),
    disconnect: () => ipcRenderer.invoke(IPC.driveDisconnect),
    folders: (parent, root) => ipcRenderer.invoke(IPC.driveFolders, parent, root),
    backupStatus: () => ipcRenderer.invoke(IPC.driveBackupStatus),
    backupSetEnabled: (enabled) => ipcRenderer.invoke(IPC.driveBackupSetEnabled, enabled),
    backupNow: () => ipcRenderer.invoke(IPC.driveBackupNow),
    backupList: () => ipcRenderer.invoke(IPC.driveBackupList),
    backupInspect: (id) => ipcRenderer.invoke(IPC.driveBackupInspect, id),
    backupRestore: (id) => ipcRenderer.invoke(IPC.driveBackupRestore, id),
    clearCache: () => ipcRenderer.invoke(IPC.driveClearCache)
  },
  sync: {
    status: () => ipcRenderer.invoke(IPC.syncStatus),
    setEnabled: (enabled) => ipcRenderer.invoke(IPC.syncSetEnabled, enabled),
    setNickname: (nickname) => ipcRenderer.invoke(IPC.syncSetNickname, nickname),
    now: () => ipcRenderer.invoke(IPC.syncNow)
  },
  packages: {
    catalog: () => ipcRenderer.invoke(IPC.packageCatalog),
    export: (selection) => ipcRenderer.invoke(IPC.packageExport, selection),
    open: () => ipcRenderer.invoke(IPC.packageOpen),
    import: (request) => ipcRenderer.invoke(IPC.packageImport, request)
  },
  lessons: {
    get: (id) => ipcRenderer.invoke(IPC.lessonsGet, id),
    text: (id) => ipcRenderer.invoke(IPC.lessonsText, id),
    setFavorite: (id, value) => ipcRenderer.invoke(IPC.lessonsSetFavorite, id, value),
    setDuration: (id, sec) => ipcRenderer.invoke(IPC.lessonsSetDuration, id, sec),
    audioPdf: (id) => ipcRenderer.invoke(IPC.lessonsAudioPdf, id),
    setAudioPdf: (id, relPath) => ipcRenderer.invoke(IPC.lessonsSetAudioPdf, id, relPath),
    readAlong: (id) => ipcRenderer.invoke(IPC.lessonsReadAlong, id),
    setReadAlongText: (id, relPath) => ipcRenderer.invoke(IPC.lessonsSetReadAlongText, id, relPath),
    setPastedText: (id, text) => ipcRenderer.invoke(IPC.lessonsSetPastedText, id, text),
    setPastedTranslation: (id, text) => ipcRenderer.invoke(IPC.lessonsSetPastedTranslation, id, text),
    searchLyrics: (track, artist) => ipcRenderer.invoke(IPC.lyricsSearch, track, artist),
    setOnlineLyrics: (id, text, synced) => ipcRenderer.invoke(IPC.lessonsSetOnlineLyrics, id, text, synced),
    translations: (id) => ipcRenderer.invoke(IPC.aiTranslations, id),
    translate: (id, redo, provider) => ipcRenderer.invoke(IPC.aiTranslate, id, redo, provider),
    translationProgress: (id) => ipcRenderer.invoke(IPC.aiTranslationProgress, id),
    wordMeaning: (word, sentence) => ipcRenderer.invoke(IPC.aiWordMeaning, word, sentence)
  },
  words: {
    list: () => ipcRenderer.invoke(IPC.wordsList),
    save: (word) => ipcRenderer.invoke(IPC.wordsSave, word),
    update: (id, patch) => ipcRenderer.invoke(IPC.wordsUpdate, id, patch),
    delete: (id) => ipcRenderer.invoke(IPC.wordsDelete, id)
  },
  progress: {
    save: (update) => ipcRenderer.invoke(IPC.progressSave, update),
    setCompleted: (id, value) => ipcRenderer.invoke(IPC.progressSetCompleted, id, value)
  },
  files: {
    openLesson: (id) => ipcRenderer.invoke(IPC.filesOpenLesson, id),
    openAsset: (id) => ipcRenderer.invoke(IPC.filesOpenAsset, id),
    showLesson: (id) => ipcRenderer.invoke(IPC.filesShowLesson, id),
    save: (request) => ipcRenderer.invoke(IPC.filesSave, request)
  },
  notebooks: {
    list: () => ipcRenderer.invoke(IPC.notebooksList),
    get: (id) => ipcRenderer.invoke(IPC.notebooksGet, id),
    create: (title) => ipcRenderer.invoke(IPC.notebooksCreate, title),
    rename: (id, title) => ipcRenderer.invoke(IPC.notebooksRename, id, title),
    delete: (id) => ipcRenderer.invoke(IPC.notebooksDelete, id),
    pages: (id) => ipcRenderer.invoke(IPC.notebooksPages, id),
    exportPdf: (id, html) => ipcRenderer.invoke(IPC.notebooksExportPdf, id, html)
  },
  pages: {
    get: (id) => ipcRenderer.invoke(IPC.pagesGet, id),
    create: (notebookId) => ipcRenderer.invoke(IPC.pagesCreate, notebookId),
    save: (id, input) => ipcRenderer.invoke(IPC.pagesSave, id, input),
    move: (id, index) => ipcRenderer.invoke(IPC.pagesMove, id, index),
    delete: (id) => ipcRenderer.invoke(IPC.pagesDelete, id)
  },
  mindmaps: {
    list: () => ipcRenderer.invoke(IPC.mindmapsList),
    get: (id) => ipcRenderer.invoke(IPC.mindmapsGet, id),
    create: (title) => ipcRenderer.invoke(IPC.mindmapsCreate, title),
    save: (id, input) => ipcRenderer.invoke(IPC.mindmapsSave, id, input),
    delete: (id) => ipcRenderer.invoke(IPC.mindmapsDelete, id),
    importFile: () => ipcRenderer.invoke(IPC.mindmapsImport)
  },
  notes: {
    list: (lessonId) => ipcRenderer.invoke(IPC.notesList, lessonId),
    create: (input) => ipcRenderer.invoke(IPC.notesCreate, input),
    update: (id, body, timestampSec) => ipcRenderer.invoke(IPC.notesUpdate, id, body, timestampSec),
    delete: (id) => ipcRenderer.invoke(IPC.notesDelete, id),
    trash: () => ipcRenderer.invoke(IPC.notesTrash),
    restore: (id) => ipcRenderer.invoke(IPC.notesRestore, id),
    emptyTrash: () => ipcRenderer.invoke(IPC.notesEmptyTrash),
    all: (courseId) => ipcRenderer.invoke(IPC.notesAll, courseId ?? null),
    toNotebook: (request) => ipcRenderer.invoke(IPC.notesToNotebook, request),
    exportMarkdown: (markdown, suggestedName) => ipcRenderer.invoke(IPC.notesExport, markdown, suggestedName)
  }
}

contextBridge.exposeInMainWorld('api', api)
