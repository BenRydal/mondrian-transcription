<script lang="ts">
  import P5Wrapper from '../lib/p5/P5Wrapper.svelte'
  import TopBar from '$lib/components/nav/TopBar.svelte'
  import WelcomeModal from '$lib/components/WelcomeModal.svelte'
  import RecoveryModal from '$lib/components/RecoveryModal.svelte'
  import DataPanel from '$lib/components/panels/DataPanel.svelte'
  import PathsPanel from '$lib/components/panels/PathsPanel.svelte'
  import CodesPanel from '$lib/components/panels/CodesPanel.svelte'
  import SettingsPanel from '$lib/components/panels/SettingsPanel.svelte'
  import HelpPanel from '$lib/components/panels/HelpPanel.svelte'
  import HistoryPanel from '$lib/components/panels/HistoryPanel.svelte'
  import ConfirmDialog from '$lib/components/dialogs/ConfirmDialog.svelte'
  import Modal from '$lib/components/dialogs/Modal.svelte'
  import ExportDialog from '$lib/components/dialogs/ExportDialog.svelte'
  import { CanvasFrame, ActivityBar, SidePanel, type ActivityBarItem } from 'svelte-p5-components'
  import { onMount } from 'svelte'
  import { get } from 'svelte/store'
  import HistorySection from '$lib/components/panels/HistorySection.svelte'
  import SessionSection from '$lib/components/panels/SessionSection.svelte'
  import {
    drawingState,
    deletePathById,
    freezePoint,
    nextPathId,
    replacePathsWithImported,
    STOPPED_TRACKING,
    type PathData,
  } from '$lib/stores/drawingState'
  import { drawingConfig } from '$lib/stores/drawingConfig'
  import { codesNeeded, MAX_CODES, resolveImportedCodes, sanitizeCodeDefs } from '$lib/codes/codes'
  import { savedLineStyle } from '$lib/lines/lineBreaks'
  import { discardOpenCodes } from '$lib/stores/codeRecorder'
  import { invalidateSpeculateClock } from '$lib/timing/sessionClocks'
  import { hasRecordedData } from '$lib/stores/sessionRecovery'
  import { formatBytes, formatPoints } from '$lib/utils/format'
  import { downloadBlob } from '$lib/utils/download'
  import { blobUrlSlot } from '$lib/utils/blobUrl'
  import { randomId } from '$lib/utils/id'
  import { isCheckpointShortcut } from '$lib/utils/keyboard'
  import { createAutosave, SessionBusyError, type AutosaveState } from '$lib/storage/autosave'
  import type {
    AssetInput,
    RestoredSession,
    SessionRecord,
    SnapshotInput,
    SnapshotMeta,
    VideoMeta,
  } from '$lib/storage/sessionDb'
  import type { YouTubeVideoRef } from '$lib/storage/schema'
  import { floorPlanUrl, type VideoExample } from '$lib/examples/videoExamples'
  import { pathLabel, sessionName } from '$lib/storage/history'
  import {
    ArchiveError,
    MAX_ARCHIVE_VIDEO_BYTES,
    archiveFileName,
    packSession,
    unpackSession,
  } from '$lib/storage/sessionArchive'
  import {
    ImportError,
    readLooseFiles,
    readMondrianZip,
    type DataExport,
  } from '$lib/import/pathImport'
  import IconWarning from '~icons/material-symbols/warning-outline'
  import IconInfo from '~icons/material-symbols/info-outline'
  import IconData from '~icons/material-symbols/folder-open-outline'
  import IconPaths from '~icons/material-symbols/route'
  import IconCodes from '~icons/material-symbols/label-outline'
  import IconHistory from '~icons/material-symbols/history'
  import IconSettings from '~icons/material-symbols/settings-outline'
  import IconHelp from '~icons/material-symbols/help-outline'

  type PanelId = 'data' | 'paths' | 'codes' | 'history' | 'settings' | 'help'
  const PANEL_LABELS: Record<PanelId, string> = {
    data: 'Data',
    paths: 'Paths',
    codes: 'Codes',
    history: 'History',
    settings: 'Settings',
    help: 'Help',
  }
  let activePanel = $state<PanelId | null>(null)
  let renderedPanel = $state<PanelId>('data')
  let panelWidth = $state(300)
  let pendingDeletePathId = $state<number | null>(null)
  let showClearAllModal = $state(false)
  type PendingLoad =
    | { kind: 'example'; id: string }
    | { kind: 'file'; file: File }
    | { kind: 'videoExample'; example: VideoExample }
    | { kind: 'importData'; data: DataExport; plan: LoadedPlan | null }
  let pendingLoad = $state<PendingLoad | null>(null)
  let exportDialog: ExportDialog
  let floorPlanName = $state<string | null>(null)
  let videoName = $state<string | null>(null)
  const fileLabel = $derived([floorPlanName, videoName].filter(Boolean).join(' · '))

  const railItems: ActivityBarItem[] = $derived([
    { id: 'data', label: PANEL_LABELS.data, icon: dataIcon },
    {
      id: 'paths',
      label: PANEL_LABELS.paths,
      icon: pathsIcon,
      badge: $drawingState.paths.length,
    },
    { id: 'codes', label: PANEL_LABELS.codes, icon: codesIcon },
    { id: 'history', label: PANEL_LABELS.history, icon: historyIcon },
    { id: 'settings', label: PANEL_LABELS.settings, icon: settingsIcon },
    { id: 'help', label: PANEL_LABELS.help, icon: helpIcon },
  ])

  function handleRailSelect(id: string) {
    const panel = id as PanelId
    activePanel = activePanel === panel ? null : panel
    if (activePanel) renderedPanel = activePanel
  }

  function confirmDeletePath() {
    const id = pendingDeletePathId
    pendingDeletePathId = null
    if (id === null) return
    void pin(`Before deleting ${pathLabel(get(drawingState).paths, id)}`)
    deletePathById(id)
  }

  let p5Component: P5Wrapper
  let showRecoveryModal = $state(false)
  let recoveredSession = $state.raw<RestoredSession | null>(null)
  let showEmptyPathWarning = $state(false)
  let notice = $state<string | null>(null)
  const floorPlanBlobUrl = blobUrlSlot()
  const videoBlobUrl = blobUrlSlot()
  let floorPlanAsset: AssetInput | null = null
  let videoAsset: (AssetInput & { meta: VideoMeta }) | null = null
  let reattachVideo = $state<VideoMeta | null>(null)
  let youtubeSource = $state.raw<YouTubeVideoRef | null>(null)
  let pendingSessionName = $state<string | null>(null)
  const videoKind = $derived(youtubeSource ? 'youtube' : videoName ? 'local' : null)
  let history = $state.raw<SnapshotMeta[]>([])
  let sessions = $state.raw<SessionRecord[]>([])
  let storageLabel = $state<string | null>(null)
  let pendingRestoreId = $state<number | null>(null)
  let pendingDeleteSession = $state<SessionRecord | null>(null)

  function getSnapshot(): SnapshotInput | null {
    const state = get(drawingState)
    if (!hasRecordedData(state.paths)) return null
    const config = get(drawingConfig)
    return {
      paths: state.paths,
      videoTime: state.videoTime,
      imageWidth: state.imageWidth,
      imageHeight: state.imageHeight,
      config: {
        isTranscriptionMode: config.isTranscriptionMode,
        exportSampleRate: config.exportSampleRate,
        strokeWeight: config.strokeWeight,
        speculateScale: config.speculateScale,
        isContinuousMode: config.lineStyle !== 'dots',
        lineStyle: config.lineStyle,
        floorPlanRotation: config.floorPlanRotation,
        codeDefs: config.codeDefs,
      },
      floorPlan: state.imageElement ? floorPlanAsset : null,
      video: config.isTranscriptionMode ? videoAsset : null,
      videoSource: config.isTranscriptionMode ? youtubeSource : null,
      lastPathId: state.lastPathId,
    }
  }

  const autosave = createAutosave({ getSnapshot, onNotice: showNotice, onTakeover: handleTakeover })
  const autosaveStatus = autosave.status
  const canWrite = $derived(!['other-tab', 'unavailable'].includes($autosaveStatus.state))
  const pausedByOtherTab = $derived($autosaveStatus.state === 'other-tab')
  const currentSession = $derived(sessions.find((s) => s.id === $autosaveStatus.sessionId) ?? null)
  const currentSessionName = $derived(
    currentSession
      ? sessionName(currentSession)
      : (pendingSessionName ?? floorPlanName ?? 'Untitled session')
  )
  const livePathIds = $derived(
    new Set($drawingState.paths.filter((p) => p.points.length > 0).map((p) => p.pathId))
  )

  let historyStale = true
  let historyLoading: Promise<void> | null = null
  let historyAgain = false
  function refreshHistory() {
    if (activePanel !== 'history') {
      historyStale = true
      return
    }
    historyStale = false
    if (historyLoading) {
      historyAgain = true
      return
    }
    historyLoading = (async () => {
      do {
        historyAgain = false
        const [h, s, estimate] = await Promise.all([
          autosave.listSnapshots(),
          autosave.listSessions(),
          autosave.storageEstimate(),
        ])
        history = h
        sessions = s
        storageLabel = estimate
          ? `Storage: ${formatBytes(estimate.usage)} used of ${formatBytes(estimate.quota)}`
          : null
      } while (historyAgain)
      historyLoading = null
    })()
  }
  $effect(() => {
    if (activePanel === 'history' && historyStale) refreshHistory()
  })

  async function pin(label: string | null) {
    const result = await autosave.checkpoint(label)
    if (result) refreshHistory()
    return result
  }

  const NOTICES: Partial<Record<AutosaveState, string>> = {
    unavailable: 'Autosave is unavailable in this window. Use Export to keep your work.',
  }
  const NOTICE_MS = 6000
  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  function showNotice(message: string) {
    notice = message
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => (notice = null), NOTICE_MS)
  }

  $effect(() => {
    if ($drawingState.isDrawing) {
      showEmptyPathWarning = false
    }
  })

  onMount(() => {
    autosave.init().then((session) => {
      if (get(autosaveStatus).state === 'other-tab') {
        // Paused: the other tab's work loads here only once that tab lets go.
      } else if (session && hasRecordedData(session.paths)) {
        recoveredSession = session
        showRecoveryModal = true
      } else {
        openWelcomeModal()
      }
      refreshHistory()
    })

    const shownNotices: AutosaveState[] = []
    const unsubscribeStatus = autosave.status.subscribe(({ state }) => {
      const message = NOTICES[state]
      if (message && !shownNotices.includes(state)) {
        shownNotices.push(state)
        showNotice(message)
      }
      if (state === 'saved') refreshHistory()
    })

    let wasRecording = false
    let lastPaths = get(drawingState).paths
    const unsubscribe = drawingState.subscribe((state) => {
      const isRecording = state.isDrawing
      const pathsChanged = state.paths !== lastPaths
      lastPaths = state.paths
      if (showRecoveryModal || !hasRecordedData(state.paths)) {
        wasRecording = isRecording
        return
      }
      if (wasRecording && !isRecording) autosave.flush()
      else if (pathsChanged) autosave.schedule()
      wasRecording = isRecording
    })
    const unsubscribeConfig = drawingConfig.subscribe(() => {
      if (!showRecoveryModal) autosave.schedule()
    })

    const flushNow = () => {
      if (!showRecoveryModal) autosave.flush()
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushNow()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', flushNow)

    // Warn before leaving with unsaved data
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasRecordedData(get(drawingState).paths)) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    window.addEventListener('keydown', handleCheckpointShortcut, { capture: true })

    return () => {
      window.removeEventListener('keydown', handleCheckpointShortcut, { capture: true })
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('pagehide', flushNow)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      unsubscribe()
      unsubscribeConfig()
      unsubscribeStatus()
      clearTimeout(noticeTimer)
      autosave.destroy()
      floorPlanBlobUrl.clear()
      videoBlobUrl.clear()
    }
  })

  function handleCheckpointShortcut(e: KeyboardEvent) {
    if (!isCheckpointShortcut(e)) return
    e.preventDefault()
    const form = (e.target as HTMLElement | null)?.closest?.('form[data-checkpoint-form]')
    if (form instanceof HTMLFormElement) return form.requestSubmit()
    if (!hasRecordedData(get(drawingState).paths)) return showNotice('Nothing to save yet.')
    void pin(null).then((result) => result && showNotice('Checkpoint saved.'))
  }

  function detachVideo() {
    p5Component.clearVideo()
    videoBlobUrl.clear()
    videoName = null
    videoAsset = null
    reattachVideo = null
    youtubeSource = null
  }

  function resetWorkspace() {
    p5Component.clearDrawing()
    detachVideo()
    floorPlanBlobUrl.clear()
    pendingSessionName = null
    floorPlanAsset = null
    floorPlanName = null
    drawingState.update((state) => ({
      ...state,
      imageElement: null,
      imageWidth: 0,
      imageHeight: 0,
      videoTime: 0,
    }))
  }

  function applyRestoredSession(session: RestoredSession) {
    const { meta, paths, floorPlan, video } = session

    if (!meta.config.isTranscriptionMode || (!meta.video && !meta.videoSource)) detachVideo()

    drawingConfig.update((config) => ({
      ...config,
      isTranscriptionMode: meta.config.isTranscriptionMode,
      exportSampleRate: meta.config.exportSampleRate ?? config.exportSampleRate,
      strokeWeight: meta.config.strokeWeight,
      speculateScale: meta.config.speculateScale,
      lineStyle: savedLineStyle(meta.config),
      floorPlanRotation: meta.config.floorPlanRotation ?? 0,
      codeDefs: sanitizeCodeDefs(meta.config.codeDefs, codesNeeded(paths)),
    }))

    discardOpenCodes()
    invalidateSpeculateClock()
    drawingState.update((state) => ({
      ...state,
      paths,
      currentPathId: Math.max(...paths.map((p) => p.pathId), 0),
      lastPathId: Math.max(state.lastPathId, meta.lastPathId ?? 0, ...paths.map((p) => p.pathId)),
      videoTime: meta.videoTime,
      imageWidth: meta.imageWidth,
      imageHeight: meta.imageHeight,
    }))

    if (floorPlan && meta.floorPlanKey) {
      const name = meta.floorPlanName ?? 'Restored floor plan'
      floorPlanAsset = { key: meta.floorPlanKey, blob: floorPlan, name }
      const image = new window.Image()
      image.onload = () => {
        p5Component.setImage(image, true)
        floorPlanName = name
      }
      image.onerror = () => console.warn('Failed to restore floor plan image from saved session')
      image.src = floorPlanBlobUrl.set(floorPlan)
    } else {
      floorPlanAsset = null
      floorPlanName = null
      drawingState.update((state) => ({ ...state, imageElement: null }))
    }

    if (meta.config.isTranscriptionMode && meta.videoSource) {
      attachYouTube(meta.videoSource, meta.videoTime)
    } else if (meta.config.isTranscriptionMode && meta.video) {
      youtubeSource = null
      if (video && meta.videoKey) {
        videoAsset = { key: meta.videoKey, blob: video, name: meta.video.name, meta: meta.video }
        attachVideo(video, meta.video.name, meta.videoTime)
      } else {
        detachVideo()
        reattachVideo = meta.video
        activePanel = renderedPanel = 'data'
      }
    }
  }

  function handleRestoreSession() {
    if (!recoveredSession || !p5Component) return
    applyRestoredSession(recoveredSession)
    showRecoveryModal = false
    recoveredSession = null
  }

  function handleTakeover(session: RestoredSession | null) {
    if (session && hasRecordedData(session.paths)) {
      resetWorkspace()
      applyRestoredSession(session)
      showNotice('The other tab closed, so this tab picked up its latest work.')
    } else {
      openWelcomeModal()
    }
    refreshHistory()
  }

  async function handleStartHere() {
    await autosave.newSession()
    resetWorkspace()
    refreshHistory()
    openWelcomeModal()
  }

  async function handleDiscardSession() {
    showRecoveryModal = false
    recoveredSession = null
    await autosave.newSession()
    refreshHistory()
  }

  async function confirmRestoreVersion() {
    const id = pendingRestoreId
    pendingRestoreId = null
    if (id === null || !p5Component) return
    const session = await autosave.loadSnapshot(id)
    if (!session) return showNotice('That saved version is damaged and cannot be restored.')
    await pin('Before restore')
    applyRestoredSession(session)
    refreshHistory()
  }

  async function restorePath(snapshotId: number, pathId: number, mode: 'replace' | 'copy') {
    const path = await autosave.loadPath(snapshotId, pathId)
    if (!path) return showNotice('That saved version is damaged and cannot be restored.')
    const entry = history.find((m) => m.id === snapshotId)
    const label = entry ? pathLabel(entry.paths, pathId) : 'path'
    await pin(`Before restoring ${label}`)
    invalidateSpeculateClock()
    // The saved path may use codes that have been removed since.
    drawingConfig.update((c) => ({
      ...c,
      codeDefs: sanitizeCodeDefs(c.codeDefs, codesNeeded([path])),
    }))
    drawingState.update((state) => {
      const paths = [...state.paths]
      const index = paths.findIndex((p) => p.pathId === pathId)
      if (mode === 'copy') {
        const id = nextPathId(state)
        const points = path.points.map((p) => freezePoint({ ...p, pathId: id }))
        paths.push({ ...path, pathId: id, points, name: `${label} (restored)` } as PathData)
        return { ...state, ...STOPPED_TRACKING, paths, lastPathId: id }
      } else if (index >= 0) {
        paths[index] = path
      } else {
        const after = paths.findIndex((p) => p.pathId > pathId)
        paths.splice(after < 0 ? paths.length : after, 0, path)
      }
      return { ...state, ...STOPPED_TRACKING, paths }
    })
    refreshHistory()
  }

  async function handleSwitchSession(id: string) {
    const session = await autosave.switchSession(id)
    resetWorkspace()
    if (session) applyRestoredSession(session)
    refreshHistory()
  }

  async function handleNewSession() {
    await autosave.newSession()
    resetWorkspace()
    refreshHistory()
    showNotice('Started a new session. Your other sessions are in the History panel.')
  }

  async function confirmDeleteSession() {
    const session = pendingDeleteSession
    pendingDeleteSession = null
    if (!session) return
    const isCurrent = session.id === autosave.sessionId
    try {
      await autosave.deleteSession(session.id)
      if (isCurrent) resetWorkspace()
    } catch (e) {
      showNotice(e instanceof SessionBusyError ? e.message : 'Could not delete the session.')
    }
    refreshHistory()
  }

  async function handleExportHistory() {
    const id = autosave.sessionId
    const bundle = id ? await autosave.exportSession(id) : null
    if (!bundle) return showNotice('Nothing has been saved in this session yet.')
    const videoBytes = [...bundle.videos.values()].reduce((sum, b) => sum + b.size, 0)
    downloadBlob(
      await packSession(bundle),
      archiveFileName(bundle.session, sessionName(bundle.session))
    )
    if (videoBytes > MAX_ARCHIVE_VIDEO_BYTES) {
      showNotice('The video is too large to include; re-attach it after importing.')
    }
  }

  /** Takes the bytes the ZIP sniff already read, rather than reading the file again. */
  async function handleImportHistory(bytes: Uint8Array) {
    try {
      const bundle = await unpackSession(bytes)
      await pin('Before import')
      const session = await autosave.importSession(bundle)
      resetWorkspace()
      if (session) applyRestoredSession(session)
      refreshHistory()
      showNotice(`Imported "${sessionName(bundle.session)}" as a new session.`)
    } catch (e) {
      showNotice(e instanceof ArchiveError ? e.message : 'Could not import that file.')
    }
  }

  function attachYouTube(ref: YouTubeVideoRef, restoreTime?: number) {
    videoBlobUrl.clear()
    videoAsset = null
    reattachVideo = null
    youtubeSource = ref
    videoName = ref.title ?? 'YouTube video'
    p5Component.setYouTube(ref.videoId, ref.aspect, restoreTime)
  }

  function attachVideo(source: Blob, name: string, restoreTime?: number) {
    const video = p5Component.setVideo(videoBlobUrl.set(source), restoreTime)
    videoName = name
    return video
  }

  function checkReattachMatch(file: File, video: HTMLVideoElement) {
    const expected = reattachVideo
    if (!expected) return
    reattachVideo = null
    const warn = () =>
      showNotice(
        `This video differs from the original (${expected.name}, ${formatBytes(expected.size)}). Recorded times may not line up.`
      )
    if (file.name !== expected.name || file.size !== expected.size) return warn()
    video.addEventListener(
      'loadedmetadata',
      () => {
        if (expected.duration && Math.abs(video.duration - expected.duration) > 0.5) warn()
      },
      { once: true }
    )
  }

  function handleVideoUpload(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (file) {
      const replacesFailed = youtubeSource !== null && p5Component.getVideoError() !== null
      const keepPaths = reattachVideo !== null || replacesFailed
      const restoreTime = keepPaths ? get(drawingState).videoTime : undefined
      if (!keepPaths) void pin('Before new video')
      youtubeSource = null
      const meta: VideoMeta = { name: file.name, size: file.size, type: file.type }
      videoAsset = { key: randomId(), blob: file, name: file.name, meta }
      const video = attachVideo(file, file.name, restoreTime)
      video.addEventListener(
        'loadedmetadata',
        () => {
          if (Number.isFinite(video.duration)) meta.duration = video.duration
          autosave.schedule()
        },
        { once: true }
      )
      checkReattachMatch(file, video)
    }
  }

  function handleImageUpload(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (file) requestLoad({ kind: 'file', file })
  }

  function loadFloorPlanFile(file: File) {
    const image = new window.Image()
    image.src = floorPlanBlobUrl.set(file)
    image.onload = () => {
      void pin('Before new floor plan')
      floorPlanAsset = { key: randomId(), blob: file, name: file.name }
      p5Component.setImage(image)
      floorPlanName = file.name
    }
  }

  // Shown instead of the ZIP's internal file name, which would also become the session
  // name (see currentSessionName).
  const IMPORTED_FLOOR_PLAN = 'Imported floor plan'

  interface LoadedPlan {
    image: HTMLImageElement
    blob: Blob
  }

  /**
   * Decode the floor plan up front, so a damaged image is reported before any of the
   * session is replaced and the apply step below can then be synchronous.
   */
  function decodeFloorPlan(data: DataExport): Promise<LoadedPlan | null> {
    if (!data.floorPlan) return Promise.resolve(null)
    const blob = new Blob([data.floorPlan.bytes as Uint8Array<ArrayBuffer>], {
      type: data.floorPlan.type,
    })
    return new Promise((resolve, reject) => {
      const image = new window.Image()
      image.onload = () => resolve({ image, blob })
      image.onerror = () => reject(new ImportError('The floor plan image could not be read.'))
      // The slot revokes the URL of the plan being replaced. Harmless even if the import
      // is then cancelled: p5 holds its own copy of that image, and autosave holds the blob.
      image.src = floorPlanBlobUrl.set(blob)
    })
  }

  /**
   * A ZIP is either kind of Mondrian export. A session archive opens as its own session,
   * so hand it to the history importer; a data export replaces this session's floor plan
   * and paths, which needs the confirm dialog first.
   */
  async function handleZipUpload(file: File) {
    try {
      const contents = await readMondrianZip(file)
      // Awaited so a failure lands in the catch below instead of going unhandled.
      if (contents.kind === 'session') return await handleImportHistory(contents.bytes)
      const { data } = contents
      requestLoad({ kind: 'importData', data, plan: await decodeFloorPlan(data) })
    } catch (e) {
      showNotice(e instanceof ImportError ? e.message : 'Could not read that ZIP.')
    }
  }

  /** CSVs picked straight from disk, with at most one image to use as the floor plan. */
  async function handleLooseUpload(csvs: File[], floorPlan: File | null) {
    try {
      const data = await readLooseFiles(csvs, floorPlan)
      requestLoad({ kind: 'importData', data, plan: await decodeFloorPlan(data) })
    } catch (e) {
      showNotice(e instanceof ImportError ? e.message : 'Could not read those files.')
    }
  }

  async function loadImportedData(data: DataExport, plan: LoadedPlan | null) {
    // Awaited, not fire-and-forget: the paths are replaced after this point, so the
    // checkpoint has to capture them first.
    await pin('Before import')
    const { paths, defs, leftOut } = resolveImportedCodes(data.paths, get(drawingConfig).codeDefs)
    drawingConfig.update((c) => ({ ...c, codeDefs: defs }))
    replacePathsWithImported(paths)

    if (plan) {
      // Only when the plan itself is replaced: imported coordinates are in unrotated
      // image space, and the recovery path of setImage skips its own rotation reset.
      drawingConfig.update((c) => ({ ...c, floorPlanRotation: 0 }))
      floorPlanAsset = { key: randomId(), blob: plan.blob, name: IMPORTED_FLOOR_PLAN }
      // Recovery mode: without it, setImage clears the paths just imported. Note it sets
      // imageWidth/imageHeight from its own loadImage callback, so those trail this tick.
      p5Component.setImage(plan.image, true)
      floorPlanName = IMPORTED_FLOOR_PLAN
      autosave.schedule()
    }

    // Imported paths are a backdrop to trace over, so recording starts a new path rather
    // than appending to one of them. This also rewinds the video and resets the clock.
    p5Component.startNewPath()

    const count = data.paths.length
    const unread = data.skipped.length
    const notes = [
      `Imported ${count} ${count === 1 ? 'path' : 'paths'} ` +
        `(${formatPoints(data.pointCount)} points)${plan ? ' and a floor plan' : ''}.`,
    ]
    const coded = paths.filter((path) => path.codes).length
    if (coded) notes.push(`${coded} ${coded === 1 ? 'path has' : 'paths have'} codes.`)
    notes.push('Started a new path.')
    if (data.unmatchedCodes.length) {
      notes.push(
        `No matching path for ${data.unmatchedCodes.join(', ')}, so those codes were not imported. ` +
          `Name a code file after its path, like ${data.paths[0].name}-codes.csv.`
      )
    }
    if (leftOut) notes.push(`Codes left out: ${leftOut}, as a session holds up to ${MAX_CODES}.`)
    if (unread) notes.push(`${unread} file${unread === 1 ? '' : 's'} could not be read.`)
    if (fallsOutsidePlan(data, plan)) {
      notes.push('Some points fall outside the floor plan, so it may not be the right one.')
    }
    showNotice(notes.join(' '))
  }

  /**
   * Imported coordinates are never clamped, so points recorded on a larger floor plan are
   * simply clipped — leaving a blank canvas that reads as a failed import rather than as a
   * mismatched plan. Worth saying out loud.
   */
  function fallsOutsidePlan(data: DataExport, plan: LoadedPlan | null) {
    // Our own decode gives the dimensions now; p5 only reports them a tick later.
    const state = get(drawingState)
    const width = plan?.image.width ?? state.imageWidth
    const height = plan?.image.height ?? state.imageHeight
    if (!width || !height) return false
    return data.paths.some((path) =>
      path.points.some((p) => p.x < 0 || p.y < 0 || p.x > width || p.y > height)
    )
  }

  /**
   * An example video resets the whole workspace into a fresh session. A floor plan only
   * erases paths in Speculate mode (see setImage in P5Wrapper), and recovery is exempt
   * there: a restored session still waiting for its floor plan keeps its paths.
   */
  function loadErasesWork(next: PendingLoad) {
    // A video example resets the whole workspace into a new session; an import replaces
    // the paths itself, in either mode, rather than relying on setImage to clear them.
    if (next.kind === 'videoExample' || next.kind === 'importData') return livePathIds.size > 0
    return (
      !$drawingConfig.isTranscriptionMode &&
      livePathIds.size > 0 &&
      $drawingState.imageElement !== null
    )
  }

  function requestLoad(next: PendingLoad) {
    if (loadErasesWork(next)) pendingLoad = next
    else applyLoad(next)
  }

  function applyLoad(next: PendingLoad) {
    if (next.kind === 'example') loadExampleData(next.id)
    else if (next.kind === 'file') loadFloorPlanFile(next.file)
    else if (next.kind === 'importData') {
      loadImportedData(next.data, next.plan).catch(() =>
        showNotice('Could not finish that import.')
      )
    } else if (next.kind === 'videoExample') {
      loadVideoExample(next.example).catch(() => showNotice('Could not load that example video.'))
    }
  }

  function confirmLoad() {
    const next = pendingLoad
    pendingLoad = null
    if (next) applyLoad(next)
  }

  function handleSavePath(onComplete?: () => void) {
    p5Component.exportAll(() => {
      onComplete?.()
    })
  }

  function handleClear() {
    p5Component.clearDrawing()
    p5Component.startNewPath()
  }

  /**
   * `fallbackPlan: false` is for callers that load their own floor plan straight after,
   * so the blank grid is neither loaded nor announced.
   */
  function handleModeSwitch(isTranscriptionMode: boolean, { fallbackPlan = true } = {}) {
    void pin('Before mode switch')
    p5Component.clearDrawing()
    detachVideo()
    p5Component.startNewPath()
    // Speculate needs a floor plan to draw on: without one, points collapse to the
    // image origin and the session controls stay hidden. Start on a blank grid instead,
    // and say so — a grid appearing unannounced reads as something the user did.
    if (!isTranscriptionMode && fallbackPlan && !get(drawingState).imageElement) {
      loadExampleData('grid', { checkpoint: null })
      showNotice('Started on a blank grid. Load a floor plan or example from the Data panel.')
    }
  }

  function handleNewPath() {
    const created = p5Component.startNewPath()
    showEmptyPathWarning = !created
  }

  function openWelcomeModal() {
    const modal = window.document.getElementById('welcome_modal')
    if (modal instanceof HTMLDialogElement) modal.showModal()
  }

  function closeWelcomeModal() {
    const modal = window.document.getElementById('welcome_modal')
    if (modal instanceof HTMLDialogElement) modal.close()
  }

  function handleTryExample() {
    if ($drawingConfig.isTranscriptionMode) {
      handleModeSwitch(false, { fallbackPlan: false })
      drawingConfig.update((c) => ({ ...c, isTranscriptionMode: false }))
    }
    requestLoad({ kind: 'example', id: 'classroom' })
    closeWelcomeModal()
  }

  async function loadVideoExample(example: VideoExample) {
    await pin('Before loading example')
    await autosave.newSession(example.title)
    resetWorkspace()
    pendingSessionName = example.title
    refreshHistory()
    attachYouTube({
      kind: 'youtube',
      videoId: example.videoId,
      title: example.title,
      aspect: example.aspect,
    })
    const url = floorPlanUrl(example)
    const name = `${example.id}.png`
    const image = new window.Image()
    image.onload = () => {
      p5Component.setImage(image)
      floorPlanName = name
    }
    image.onerror = () => showNotice('Could not load the example floor plan.')
    image.src = url
    keepExampleFloorPlan(url, `example-floorplan-${example.id}`, name)
  }

  function keepExampleFloorPlan(url: string, key: string, name: string) {
    fetch(url)
      .then((r) => r.blob())
      .then((blob) => {
        floorPlanAsset = { key, blob, name }
        autosave.schedule()
      })
      .catch((e) => console.warn('Could not keep example floor plan for autosave:', e))
  }

  // Examples whose display name should not read as a file name.
  const EXAMPLE_NAMES: Record<string, string> = { grid: 'Blank grid' }

  function loadExampleData(
    imageID: string,
    options: { checkpoint?: string | null; name?: string } = {}
  ) {
    const {
      checkpoint = 'Before loading example',
      name = EXAMPLE_NAMES[imageID] ?? `${imageID}.png`,
    } = options
    const filePath = `/examples/${imageID}.png`
    const image = new window.Image()
    image.src = filePath
    image.onload = () => {
      if (checkpoint) void pin(checkpoint)
      p5Component.setImage(image)
      floorPlanName = name
      floorPlanAsset = null
      keepExampleFloorPlan(filePath, randomId(), name)
    }
    image.onerror = (error) => {
      window.console.error(`Error loading example image from ${filePath}:`, error)
    }
  }
</script>

{#if showRecoveryModal && recoveredSession}
  <RecoveryModal
    session={recoveredSession}
    onRestore={handleRestoreSession}
    onDiscard={handleDiscardSession}
  />
{/if}

<Modal open={pausedByOtherTab} title="Open in another tab" onClose={() => {}}>
  <p class="mb-4 text-sm">
    This session is open in another tab. This tab is paused so it cannot overwrite that work. Close
    the other tab to continue here with its latest work, or start a new session in this tab.
  </p>
  <div class="flex justify-end">
    <button class="btn btn-primary btn-sm" onclick={handleStartHere}
      >Start a new session here</button
    >
  </div>
</Modal>

{#snippet dataIcon()}<IconData />{/snippet}
{#snippet pathsIcon()}<IconPaths />{/snippet}
{#snippet codesIcon()}<IconCodes />{/snippet}
{#snippet historyIcon()}<IconHistory />{/snippet}
{#snippet settingsIcon()}<IconSettings />{/snippet}
{#snippet helpIcon()}<IconHelp />{/snippet}

<div class="app-frame">
  <CanvasFrame>
    {#snippet top()}
      <TopBar
        {fileLabel}
        onNewPath={handleNewPath}
        onExport={() => exportDialog.start()}
        onModeSwitch={handleModeSwitch}
        hasPaths={livePathIds.size > 0}
        hasVideo={videoName !== null}
      />
    {/snippet}

    {#snippet leftRail()}
      <nav class="left-rail" aria-label="Sidebar" data-ui-element>
        <ActivityBar
          activeId={activePanel ?? undefined}
          onSelect={handleRailSelect}
          items={railItems}
        />
        <div
          id="side-panel"
          role="tabpanel"
          aria-label="{PANEL_LABELS[renderedPanel]} panel"
          class="side-panel-shell"
          class:side-panel-shell--open={activePanel !== null}
          style:width="{activePanel ? panelWidth : 0}px"
          inert={activePanel === null}
        >
          <SidePanel
            open={true}
            title={PANEL_LABELS[renderedPanel]}
            bind:width={panelWidth}
            onClose={() => (activePanel = null)}
          >
            {#if renderedPanel === 'data'}
              <DataPanel
                onImageUpload={handleImageUpload}
                onVideoUpload={handleVideoUpload}
                onZipUpload={handleZipUpload}
                onLooseUpload={handleLooseUpload}
                onSelectExample={(id) => requestLoad({ kind: 'example', id })}
                onSelectVideoExample={(example) => requestLoad({ kind: 'videoExample', example })}
                autosave={$autosaveStatus}
                {reattachVideo}
              />
            {:else if renderedPanel === 'paths'}
              <PathsPanel
                onDelete={(id) => (pendingDeletePathId = id)}
                onClearAll={() => (showClearAllModal = true)}
              />
            {:else if renderedPanel === 'codes'}
              <CodesPanel />
            {:else if renderedPanel === 'history'}
              <HistoryPanel autosave={$autosaveStatus} {storageLabel}>
                {#snippet sessionSection()}
                  <SessionSection
                    {sessions}
                    currentId={$autosaveStatus.sessionId}
                    currentName={currentSessionName}
                    {canWrite}
                    onSwitch={handleSwitchSession}
                    onNew={handleNewSession}
                    onRename={(id, name) => autosave.renameSession(id, name).then(refreshHistory)}
                    onDelete={(s) => (pendingDeleteSession = s)}
                    onExport={handleExportHistory}
                    onImport={handleZipUpload}
                  />
                {/snippet}
                {#snippet historySection()}
                  <HistorySection
                    entries={history}
                    {livePathIds}
                    {canWrite}
                    onCheckpoint={(name) =>
                      pin(name).then((r) => !r && showNotice('Nothing to save yet.'))}
                    onRestore={(id) => (pendingRestoreId = id)}
                    onRestorePath={restorePath}
                    onRename={(id, label) =>
                      autosave.renameSnapshot(id, label).then(refreshHistory)}
                    onDelete={(id) => autosave.deleteSnapshot(id).then(refreshHistory)}
                  />
                {/snippet}
              </HistoryPanel>
            {:else if renderedPanel === 'settings'}
              <SettingsPanel />
            {:else if renderedPanel === 'help'}
              <HelpPanel onOpenWelcome={openWelcomeModal} {videoKind} />
            {/if}
          </SidePanel>
        </div>
      </nav>
    {/snippet}

    {#snippet canvas()}
      <P5Wrapper bind:this={p5Component} onVideoUpload={handleVideoUpload} />
    {/snippet}
  </CanvasFrame>
</div>

<ConfirmDialog
  open={pendingDeletePathId !== null}
  title="Delete Path?"
  message="This will delete the selected path and all its recorded points."
  confirmLabel="Delete"
  onConfirm={confirmDeletePath}
  onCancel={() => (pendingDeletePathId = null)}
  class="w-72"
/>

<ConfirmDialog
  open={pendingLoad?.kind === 'videoExample'}
  title="Load Example Video?"
  message="This starts a new session and clears the current floor plan, video and recorded paths. Your current session is kept in the History panel, so you can switch back to it."
  confirmLabel="Load Example"
  onConfirm={confirmLoad}
  onCancel={() => (pendingLoad = null)}
/>

<ConfirmDialog
  open={pendingLoad?.kind === 'file' || pendingLoad?.kind === 'example'}
  title="Replace Floor Plan?"
  message="Loading a different floor plan will delete all recorded paths. A checkpoint is saved first, so you can restore them from History."
  confirmLabel="Replace"
  onConfirm={confirmLoad}
  onCancel={() => (pendingLoad = null)}
/>

<ConfirmDialog
  open={pendingLoad?.kind === 'importData'}
  title="Replace this session's data?"
  message="Importing replaces the floor plan and every recorded path in this session. A checkpoint is saved first, so you can restore them from History."
  confirmLabel="Import"
  onConfirm={confirmLoad}
  onCancel={() => (pendingLoad = null)}
/>

<ConfirmDialog
  open={showClearAllModal}
  title="Clear All Paths?"
  message="This will delete all recorded paths. A checkpoint is saved first, so you can restore them from History."
  confirmLabel="Clear All"
  onConfirm={() => {
    void pin('Before Clear All')
    handleClear()
    showClearAllModal = false
  }}
  onCancel={() => (showClearAllModal = false)}
/>

<ConfirmDialog
  open={pendingRestoreId !== null}
  title="Restore This Version?"
  message="Your current work is saved as a checkpoint first, then replaced with this saved version."
  confirmLabel="Restore"
  onConfirm={confirmRestoreVersion}
  onCancel={() => (pendingRestoreId = null)}
/>

<ConfirmDialog
  open={pendingDeleteSession !== null}
  title="Delete Session?"
  message={pendingDeleteSession
    ? `"${sessionName(pendingDeleteSession)}" and all ${pendingDeleteSession.snapshotCount} of its saved versions and checkpoints will be permanently deleted. No checkpoint is kept. Use Export history first if you might need it.`
    : ''}
  confirmLabel="Delete Session"
  onConfirm={confirmDeleteSession}
  onCancel={() => (pendingDeleteSession = null)}
/>

<ExportDialog bind:this={exportDialog} onSavePath={handleSavePath} />

<WelcomeModal onClose={closeWelcomeModal} onTryExample={handleTryExample} />

{#snippet toast(alertClass: string, message: string, role?: 'status')}
  <div class="fixed top-20 left-4 right-4 flex justify-center pointer-events-none z-50">
    <div class="alert {alertClass} shadow-lg max-w-md pointer-events-auto" {role}>
      {#if alertClass === 'alert-warning'}
        <IconWarning class="h-5 w-5" />
      {:else}
        <IconInfo class="h-5 w-5" />
      {/if}
      <span class="text-sm">{message}</span>
    </div>
  </div>
{/snippet}

{#if notice}
  {@render toast('alert-info', notice, 'status')}
{/if}

{#if showEmptyPathWarning}
  {@render toast(
    'alert-warning',
    'Please record some data on the current path before adding a new one.'
  )}
{/if}

<style>
  .app-frame {
    height: 100vh;
    height: 100dvh;
  }

  .left-rail {
    position: relative;
    display: flex;
    height: 100%;
    min-height: 0;
    border-right: 1px solid var(--color-base-300);
    --activity-bar-bg: var(--color-base-100);
    --activity-bar-border: var(--color-base-300);
    --activity-bar-fg: color-mix(in srgb, var(--color-base-content) 60%, transparent);
    --activity-bar-fg-hover: var(--color-base-content);
    --activity-bar-bg-hover: var(--color-base-200);
    --activity-bar-fg-active: var(--color-base-content);
    --activity-bar-bg-active: color-mix(in srgb, var(--color-primary) 15%, transparent);
    --activity-bar-accent: var(--color-primary);
    --activity-bar-focus: var(--color-primary);
    --side-panel-bg: var(--color-base-100);
    --side-panel-border: var(--color-base-300);
    --side-panel-title-fg: color-mix(in srgb, var(--color-base-content) 70%, transparent);
    --side-panel-close-fg: color-mix(in srgb, var(--color-base-content) 70%, transparent);
  }

  .side-panel-shell {
    display: flex;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    transition: width 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  @media (max-width: 1023px) {
    .side-panel-shell {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 100%;
      z-index: 40;
    }
    .side-panel-shell--open {
      box-shadow: 4px 0 12px rgb(0 0 0 / 0.12);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .side-panel-shell {
      transition: none;
    }
  }
</style>
