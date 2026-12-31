import { useState, useCallback, useEffect, useRef, lazy, Suspense } from 'react'
import { FileUpload } from './components/FileUpload'
import { FileHistoryPanel } from './components/FileHistoryPanel'
import { addFileHistoryEntry } from './lib/fileHistory'
import { ValidationPanel } from './components/ValidationPanel'
import { TrainingView } from './components/training/TrainingView'
import { ToolsView } from './components/tools/ToolsView'
import { RawSourceViewer } from './components/RawSourceViewer'
import { ClinicalView } from './components/clinical/ClinicalView'
import { InspectorView } from './components/InspectorView'
import { BuilderView } from './builder/views/BuilderView'
import { AuthProvider, useAuth } from './auth/AuthContext'
import { AuthGate } from './auth/AuthGate'
import { SharedPatientsView } from './shared/SharedPatientsView'
import { AccountPage } from './account/AccountPage'
import { isAuthEnabled } from './lib/api'
import { OnboardingProvider, useOnboarding } from './onboarding/OnboardingContext'
import { GuideNavProvider } from './onboarding/GuideNavContext'
import { TourOverlay } from './onboarding/TourOverlay'
import { FeaturePrompt } from './onboarding/FeaturePrompt'
import { PAGE_TOURS, TRAINING_DISCLAIMER_ID } from './onboarding/tourDefinitions'
import { HelpMenu } from './onboarding/HelpMenu'
import { InfoHint } from './onboarding/InfoHint'
import { AppGuideView, type GuidePageId } from './onboarding/AppGuideView'
import type { DraftRecord } from './builder/types'
import { parseBundle, normalizePastedJson, stripBom } from './fhir/parser'
import { downloadJson } from './lib/download'
import { extractOperationIssues } from './fhir/operationOutcomes'
import { buildIncomingRefs } from './fhir/incomingRefs'
import { validateBundle, cleanDanglingRefs } from './fhir/validator'
import { validateSnomedCodes, applyTransferDegrade, buildUnmutatedIssues, passedSnomedMessage, checkSnomedStatuses, uncheckedCodesIssues } from './fhir/snomedDegrade'
import type { SnomedCodingRef } from './fhir/snomedDegrade'
import { SnomedCheckingBanner } from './components/SnomedCheckingBanner'
import { SnomedDegradePrompt } from './components/SnomedDegradePrompt'
import { extractMedications } from './fhir/medications'
import { extractAllergies } from './fhir/allergies'
import { extractProblems } from './fhir/problems'
import { extractConsultations } from './fhir/consultations'
import { extractImmunisations } from './fhir/immunisations'
import { extractInvestigations } from './fhir/investigations'
import { extractReferrals } from './fhir/referrals'
import { extractDiaryEntries } from './fhir/diaryEntries'
import { extractCodedData } from './fhir/codedData'
import { extractDocuments } from './fhir/documents'
import { extractPatientInfo, getOrganisationName } from './fhir/utils'
import { extractPractitioners, extractPractitionerRoles, extractOrganisations, extractHealthcareServices, extractLocations, extractFhirMedications } from './fhir/supportingResources'
import { extractLists } from './fhir/lists'
import type { ValidationResult, GpConnectBundle } from './fhir/types'
import type { DomainId } from './components/clinical/domains'
import sampleBundle from './sample-data/medications-bundle.json'

// Lazy so the component library and its styles load only when the tab is opened.
const RecordViewer = lazy(() => import('./record-viewer/RecordViewer'))

type ActiveTab = 'clinical' | 'record-viewer' | 'raw' | 'validation' | 'inspector' | 'training' | 'builder' | 'patients' | 'account' | 'app-guide' | 'tools'

interface LoadedBundle {
  source: string
  /** Source text before the SNOMED CT check degraded any codes — only set when a degradation happened, so a toggle can compare against it. */
  originalSource?: string
  filename: string
  label: string
  format: 'json' | 'xml'
  validation: ValidationResult
  record: GpConnectBundle
  /** Set once the user has answered the transfer-degrade prompt (JSON bundles
   * with unrecognised codes only) — drives the status badge in the header. */
  degradeStatus?: 'degraded' | 'kept'
  degradedCodeCount?: number
}

interface DegradePromptState {
  bundle: fhir3.Bundle
  invalidRefs: SnomedCodingRef[]
  uniqueCodesChecked: number
  loadToken: number
}

function AppContent() {
  const { user, profile, isLoading, logout } = useAuth()
  const [loaded, setLoaded] = useState<LoadedBundle | null>(null)
  const [checkingSnomed, setCheckingSnomed] = useState(false)
  const [showOriginalSource, setShowOriginalSource] = useState(false)
  const [degradePrompt, setDegradePrompt] = useState<DegradePromptState | null>(null)
  const snomedCheckTokenRef = useRef(0)
  const [tab, setTab] = useState<ActiveTab>('inspector')
  const [trainingPage, setTrainingPage] = useState<DomainId | null>(null)
  const [parseError, setParseError] = useState<string | null>(null)
  const [jumpToId, setJumpToId] = useState<string | null>(null)
  const [jumpToRecord, setJumpToRecord] = useState<{ domain: DomainId; id: string } | null>(null)
  const [pasteText, setPasteText] = useState('')
  const [pendingSharedDraft, setPendingSharedDraft] = useState<DraftRecord | null>(null)
  const [pendingSharedDraftId, setPendingSharedDraftId] = useState<string | null>(null)
  const [pendingSharedDraftVersion, setPendingSharedDraftVersion] = useState<number | null>(null)
  const [guidePage, setGuidePage] = useState<GuidePageId | null>(null)
  const [guideAnchor, setGuideAnchor] = useState<string | null>(null)
  const prevTabRef = useRef<ActiveTab>('inspector')
  const builderDirtyRef = useRef(false)
  // True once the currently loaded record was produced by "Build a Record"
  // (Preview FHIR / Load into viewer), so the main workspace tab bar can
  // offer a way back into the builder — otherwise navigating to Raw Source
  // or Clinical View from there is a one-way trip. Cleared on any load that
  // didn't originate from the builder (sample data, paste, upload, shared
  // drafts, training examples all go through handleLoad directly).
  const [loadedFromBuilder, setLoadedFromBuilder] = useState(false)

  const { ready, startTour, isTourDone, isTourSnoozed, isHintDismissed } = useOnboarding()

  // `tab` keeps its last value (e.g. 'clinical') while the home/get-started
  // screen is shown, since that screen is gated on `!loaded` rather than a
  // tab value of its own — so the header help menu needs this derived value
  // instead of raw `tab` to know what's actually on screen.
  const STANDALONE_TABS: ActiveTab[] = ['builder', 'account', 'patients', 'app-guide', 'training', 'tools']
  const visibleTab: ActiveTab | 'home' =
    !loaded && !STANDALONE_TABS.includes(tab) ? 'home' : tab

  const handleOpenGuide = useCallback((guideFile: string, anchor: string) => {
    prevTabRef.current = tab
    setGuidePage(guideFile as GuidePageId)
    setGuideAnchor(anchor)
    setTab('app-guide')
  }, [tab])

  // Tutorials wait while a dialog needs an answer first.
  const tutorialsBlocked = degradePrompt !== null || (visibleTab === 'training' && !isHintDismissed(TRAINING_DISCLAIMER_ID))

  // A page's tour runs the first time someone reaches it.
  useEffect(() => {
    const id = PAGE_TOURS[visibleTab].id
    if (ready && !tutorialsBlocked && !isTourDone(id) && !isTourSnoozed(id)) startTour(id)
  }, [visibleTab, ready, tutorialsBlocked, isTourDone, isTourSnoozed, startTour])

  const handleBuilderDirtyChange = useCallback((isDirty: boolean) => {
    builderDirtyRef.current = isDirty
  }, [])

  const handleLoadSharedDraft = useCallback((draft: DraftRecord, id: string, version: number) => {
    setPendingSharedDraft(draft)
    setPendingSharedDraftId(id)
    setPendingSharedDraftVersion(version)
    setTab('builder')
  }, [])

  const handleJumpToSource = useCallback((id: string) => {
    setJumpToId(id)
    setTab('inspector')
  }, [])

  const handleViewRecordFhir = useCallback((domain: DomainId, id: string) => {
    setJumpToRecord({ domain, id })
    setTab('inspector')
  }, [])

  const handleOpenTraining = useCallback((domain: DomainId) => {
    prevTabRef.current = tab
    setTrainingPage(domain)
    setTab('training')
  }, [tab])

  const handleOpenAccount = useCallback(() => {
    prevTabRef.current = tab
    setTab('account')
  }, [tab])
  type ThemeMode = 'light' | 'dark' | 'system'
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const stored = localStorage.getItem('theme')
      if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
    } catch { /* storage unavailable */ }
    return 'system'
  })

  useEffect(() => {
    const apply = (isDark: boolean) => document.documentElement.classList.toggle('dark', isDark)
    try { localStorage.setItem('theme', themeMode) } catch { /* storage unavailable */ }
    if (themeMode === 'dark') { apply(true); return }
    if (themeMode === 'light') { apply(false); return }
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    apply(mq.matches)
    const handler = (e: MediaQueryListEvent) => apply(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [themeMode])

  const cycleTheme = () => setThemeMode(m => m === 'light' ? 'dark' : m === 'dark' ? 'system' : 'light')

  const buildRecordFromBundle = useCallback((data: fhir3.Bundle): GpConnectBundle => ({
    patient: extractPatientInfo(data),
    practiceOrganisation: getOrganisationName(data),
    medications: extractMedications(data),
    allergies: extractAllergies(data),
    problems: extractProblems(data),
    consultations: extractConsultations(data),
    immunisations: extractImmunisations(data),
    investigations: extractInvestigations(data),
    referrals: extractReferrals(data),
    diaryEntries: extractDiaryEntries(data),
    codedData: extractCodedData(data),
    documents: extractDocuments(data),
    fhirMedications: extractFhirMedications(data),
    practitioners: extractPractitioners(data),
    practitionerRoles: extractPractitionerRoles(data),
    organisations: extractOrganisations(data),
    healthcareServices: extractHealthcareServices(data),
    locations: extractLocations(data),
    lists: extractLists(data),
    operationIssues: extractOperationIssues(data),
    incomingRefs: buildIncomingRefs(data),
    fhir: data,
  }), [])

  const handleLoad = useCallback((text: string, filename: string, label?: string, initialTab: ActiveTab = 'inspector') => {
    setParseError(null)
    setLoadedFromBuilder(false)
    const parsed = parseBundle(text)
    if (!parsed.ok) {
      setParseError(parsed.error)
      return
    }
    // Keep `source` in step with the parsed bundle: drop any BOM, and
    // re-serialise when a bare resource/array was wrapped into a Bundle so
    // the Inspector's line index points at the bundle actually rendered.
    text = parsed.wrapped ? JSON.stringify(parsed.data, null, 2) : stripBom(text)
    // The validators and domain extractors assume well-formed FHIR; a bundle
    // shaped in a way they don't expect must surface as an error, not leave
    // the screen unchanged with the exception lost in the console.
    let validation: ReturnType<typeof validateBundle>
    let record: ReturnType<typeof buildRecordFromBundle>
    try {
      validation = validateBundle(parsed.data)
      record = buildRecordFromBundle(parsed.data)
    } catch (e) {
      console.error('[load] could not read bundle', e)
      setParseError(`The file parsed as FHIR ${parsed.format.toUpperCase()} but could not be read as a GP Connect record: ${(e as Error).message ?? String(e)}`)
      return
    }
    setLoaded({ source: text, filename, label: label ?? filename, format: parsed.format, validation, record })
    setShowOriginalSource(false)
    setDegradePrompt(null)
    setTab(initialTab)

    const loadToken = ++snomedCheckTokenRef.current
    setCheckingSnomed(true)
    // Only validates against the terminology server — never mutates. Invalid
    // JSON-bundle codes go to the transfer-degrade prompt below instead of
    // being degraded automatically; XML bundles (which can't be mutated
    // anyway) and error/all-valid outcomes are handled inline as before.
    validateSnomedCodes(parsed.data)
      .then(validation => {
        if (snomedCheckTokenRef.current !== loadToken) return // a newer file was loaded meanwhile
        setCheckingSnomed(false)

        if (validation.checkFailed) {
          setLoaded(prev => prev ? {
            ...prev,
            validation: {
              ...prev.validation,
              issues: [...prev.validation.issues, {
                severity: 'info',
                message: `Could not verify SNOMED CT codes — terminology server unavailable (${validation.errorMessage})`,
                path: 'Bundle',
              }],
            },
          } : prev)
          return
        }

        if (validation.uniqueCodesChecked === 0) return

        // Codes the server gave no verdict on are reported, never degraded.
        const unchecked = uncheckedCodesIssues(validation.uncheckedCodes)
        if (unchecked.length > 0) {
          setLoaded(prev => prev ? { ...prev, validation: { ...prev.validation, issues: [...prev.validation.issues, ...unchecked] } } : prev)
        }

        if (validation.invalidRefs.length === 0) {
          const passed = passedSnomedMessage(validation.uniqueCodesChecked, 0, validation.uncheckedCodes.length)
          setLoaded(prev => prev ? { ...prev, validation: { ...prev.validation, passed: [...prev.validation.passed, ...passed] } } : prev)
          return
        }

        if (parsed.format !== 'json') {
          // No serializer exists to write changes back to XML, so there's
          // nothing to ask about — report the invalid codes as before.
          const issues = buildUnmutatedIssues(validation.invalidRefs, 'xml')
          setLoaded(prev => prev ? { ...prev, validation: { ...prev.validation, issues: [...prev.validation.issues, ...issues] } } : prev)
          return
        }

        // JSON bundle with codes the terminology server doesn't recognise —
        // ask the user whether to keep the file unchanged or transfer-degrade
        // it, rather than degrading unconditionally.
        setDegradePrompt({ bundle: parsed.data, invalidRefs: validation.invalidRefs, uniqueCodesChecked: validation.uniqueCodesChecked, loadToken })
      })
      .catch(() => {
        if (snomedCheckTokenRef.current !== loadToken) return
        setCheckingSnomed(false)
      })

    // Bulk active/inactive (+ dm+d "withdrawn") tagging — a separate, purely
    // additive check alongside the validate/degrade flow above. Runs
    // concurrently against the same (not-yet-mutated) bundle; safe because
    // any transfer-degrade mutation only happens later still, once the user
    // has answered the prompt — well after this has taken its own snapshot
    // of the codings to check.
    checkSnomedStatuses(parsed.data)
      .then(snomedStatus => {
        if (snomedCheckTokenRef.current !== loadToken) return
        setLoaded(prev => (prev ? { ...prev, record: { ...prev.record, snomedStatus } } : prev))
      })
      .catch(() => {
        // Best-effort UI tagging only — leave snomedStatus unset on failure.
      })
  }, [buildRecordFromBundle])

  const handleKeepOriginalOnImport = useCallback(() => {
    if (!degradePrompt) return
    if (snomedCheckTokenRef.current === degradePrompt.loadToken) {
      const issues = buildUnmutatedIssues(degradePrompt.invalidRefs, 'kept')
      setLoaded(prev => prev ? {
        ...prev,
        degradeStatus: 'kept',
        degradedCodeCount: degradePrompt.invalidRefs.length,
        validation: { ...prev.validation, issues: [...prev.validation.issues, ...issues] },
      } : prev)
    }
    setDegradePrompt(null)
  }, [degradePrompt])

  const handleTransferDegradeOnImport = useCallback(() => {
    if (!degradePrompt) return
    if (snomedCheckTokenRef.current === degradePrompt.loadToken) {
      const { issues, degradedCount } = applyTransferDegrade(degradePrompt.bundle, degradePrompt.invalidRefs)
      const updatedSource = JSON.stringify(degradePrompt.bundle, null, 2)
      setLoaded(prev => {
        if (!prev) return prev
        return {
          ...prev,
          source: updatedSource,
          originalSource: prev.source,
          record: { ...buildRecordFromBundle(degradePrompt.bundle), snomedStatus: prev.record.snomedStatus },
          degradeStatus: 'degraded',
          degradedCodeCount: degradedCount,
          validation: { ...prev.validation, issues: [...prev.validation.issues, ...issues] },
        }
      })
    }
    setDegradePrompt(null)
  }, [degradePrompt, buildRecordFromBundle])

  // Records a real File System Access handle (where the browser provided one)
  // alongside a cached copy of the text, so this file can reappear in the
  // "Recent files" list and be reopened either from cache or re-read from disk.
  const handleFileUploadLoad = useCallback((text: string, filename: string, fileHandle?: FileSystemFileHandle) => {
    handleLoad(text, filename)
    void addFileHistoryEntry({ filename, label: filename, source: 'file', content: text, fileHandle })
  }, [handleLoad])

  const handleLoadSample = useCallback(() => {
    const text = JSON.stringify(sampleBundle, null, 2)
    handleLoad(text, 'medications-bundle.json', 'Sample Data')
  }, [handleLoad])

  const handleLoadFullSample = useCallback(async () => {
    setParseError(null)
    try {
      const res = await fetch(import.meta.env.BASE_URL + 'gpc-sample-bundle.json')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const text = await res.text()
      handleLoad(text, 'gpc-sample-bundle.json', 'Sample Data')
    } catch (err) {
      setParseError('Failed to load full sample bundle: ' + (err instanceof Error ? err.message : String(err)))
    }
  }, [handleLoad])

  const handleLoadPasted = useCallback(() => {
    if (!pasteText.trim()) return
    setParseError(null)
    const normalized = normalizePastedJson(pasteText)
    if (!normalized.ok) {
      setParseError(normalized.error)
      return
    }
    const text = JSON.stringify(normalized.data, null, 2)
    handleLoad(text, 'pasted-bundle.json', 'Pasted JSON')
    const pastedAt = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    const patient = extractPatientInfo(normalized.data)
    const patientName = [patient?.givenName, patient?.familyName].filter(Boolean).join(' ')
    const label = patientName ? `${patientName} — Pasted JSON — ${pastedAt}` : `Pasted JSON — ${pastedAt}`
    void addFileHistoryEntry({ filename: 'pasted-bundle.json', label, source: 'paste', content: text })
    setPasteText('')
  }, [pasteText, handleLoad])

  // Load a `fhir_examples/*.json` file referenced from a training guide the same
  // way pasted JSON is loaded — tolerating individual resources, arrays, and
  // partial bundles, not just fully spec-compliant Bundles.
  const handleLoadExample = useCallback((filename: string, data: unknown) => {
    setParseError(null)
    const normalized = normalizePastedJson(JSON.stringify(data))
    if (!normalized.ok) {
      setParseError(normalized.error)
      return
    }
    handleLoad(JSON.stringify(normalized.data, null, 2), filename, `Training example — ${filename}`)
  }, [handleLoad])

  const handleClear = useCallback(() => {
    setLoaded(null)
    setParseError(null)
    setLoadedFromBuilder(false)
    setDegradePrompt(null)
  }, [])

  const handleLoadFromBuilder = useCallback((json: string, filename: string, initialTab?: 'inspector' | 'raw') => {
    handleLoad(json, filename, 'Built Patient Record', initialTab)
    setLoadedFromBuilder(true)
  }, [handleLoad])

  if (isAuthEnabled && isLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-nhs-grey-5 dark:bg-canvas">
        <div className="text-sm text-nhs-grey-3 dark:text-muted">Loading…</div>
      </div>
    )
  }

  if (isAuthEnabled && !user) {
    return <AuthGate />
  }

  return (
    <GuideNavProvider value={{ openGuide: handleOpenGuide }}>
    <div className="h-screen flex flex-col bg-nhs-grey-5 overflow-hidden">
      <TourOverlay />
      <FeaturePrompt page={visibleTab} blocked={tutorialsBlocked} />
      {/* NHS-style header */}
      <header className="gpc-chrome bg-nhs-blue text-white shadow-md shrink-0">
        <div className="max-w-screen-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* NHS logo mark */}
            <div className="gpc-nhs-logo bg-white text-nhs-blue font-extrabold text-sm px-2 py-1 rounded leading-tight">NHS</div>
            <div>
              <h1 className="text-base font-semibold leading-tight">GP Connect Demonstrator</h1>
              <p className="text-xs opacity-75 leading-tight flex items-center flex-wrap gap-x-1">
                <span>Access Record Structured · FHIR STU3</span>
                {loaded && <span className="opacity-100 font-medium">· {loaded.label}</span>}
                {loaded?.degradeStatus === 'degraded' && (
                  <span
                    className="px-1.5 py-0.5 rounded-full bg-amber-400 text-nhs-grey-1 text-[10px] font-semibold leading-none"
                    title={`${loaded.degradedCodeCount} unrecognised code${loaded.degradedCodeCount === 1 ? '' : 's'} transfer-degraded on import, as a consuming system would. Compare against the original in Inspector/Raw Source.`}
                  >
                    Transfer-degraded on import
                  </span>
                )}
                {loaded?.degradeStatus === 'kept' && (
                  <span
                    className="px-1.5 py-0.5 rounded-full bg-white/20 border border-white/40 text-[10px] font-semibold leading-none"
                    title={`${loaded.degradedCodeCount} unrecognised code${loaded.degradedCodeCount === 1 ? '' : 's'} found on import — kept unchanged at your choice. See Validation for details.`}
                  >
                    Original codes kept
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <HelpMenu currentTab={visibleTab} onOpenGuide={() => handleOpenGuide('overview', '')} />
            <button
              onClick={cycleTheme}
              className="text-white opacity-70 hover:opacity-100 border border-white/40 hover:border-white/80 p-1.5 rounded transition-all"
              title={themeMode === 'light' ? 'Light mode — click for dark' : themeMode === 'dark' ? 'Dark mode — click for system' : 'System mode — click for light'}
            >
              {themeMode === 'light' ? (
                /* Sun icon */
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" clipRule="evenodd" />
                </svg>
              ) : themeMode === 'dark' ? (
                /* Moon icon */
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
                </svg>
              ) : (
                /* Monitor/system icon */
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M3 5a2 2 0 012-2h10a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2V5zm2-1a1 1 0 00-1 1v6a1 1 0 001 1h10a1 1 0 001-1V5a1 1 0 00-1-1H5zm3 10a1 1 0 000 2h4a1 1 0 100-2H8z" clipRule="evenodd" />
                </svg>
              )}
            </button>
            {loaded && (
              <button
                onClick={handleClear}
                className="text-xs text-white opacity-70 hover:opacity-100 border border-white/40 hover:border-white/80 px-3 py-1.5 rounded transition-all"
              >
                ← Load different file
              </button>
            )}
            {profile && (
              <>
                <button
                  onClick={handleOpenAccount}
                  className="text-xs text-white/70 hover:text-white border-l border-white/20 pl-2 hover:underline"
                >
                  {profile.display_name ?? profile.username}
                </button>
                <button
                  onClick={logout}
                  className="text-xs text-white opacity-70 hover:opacity-100 border border-white/40 hover:border-white/80 px-2 py-1.5 rounded transition-all"
                >
                  Sign out
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {tab === 'builder' ? (
        <main className="flex-1 flex flex-col min-h-0 max-w-screen-2xl mx-auto w-full px-4 pt-3 pb-4 gap-3">
          <div className="flex items-center gap-1 border-b border-nhs-grey-4">
            <button
              onClick={() => {
                if (
                  builderDirtyRef.current &&
                  !window.confirm('You have unsaved changes in the Record Builder. Leave without saving your draft?')
                ) return
                setTab('inspector')
              }}
              className="px-4 py-2 text-sm font-medium rounded-t transition-colors text-nhs-grey-2 hover:text-nhs-blue"
            >
              ← {loaded ? 'Inspector view' : 'Load a bundle'}
            </button>
            <button className="px-4 py-2 text-sm font-medium rounded-t bg-white border border-b-white border-nhs-grey-4 text-nhs-blue -mb-px">
              Build a Record
            </button>
          </div>
          <div className="flex-1 min-h-0 bg-white rounded-lg border border-nhs-grey-4 overflow-hidden">
            <BuilderView
              onLoad={handleLoadFromBuilder}
              onDirtyChange={handleBuilderDirtyChange}
              pendingDraft={pendingSharedDraft}
              pendingDraftId={pendingSharedDraftId}
              pendingDraftVersion={pendingSharedDraftVersion}
              onPendingDraftConsumed={() => {
                setPendingSharedDraft(null)
                setPendingSharedDraftId(null)
                setPendingSharedDraftVersion(null)
              }}
            />
          </div>
        </main>
      ) : tab === 'account' ? (
        <main className="flex-1 flex flex-col min-h-0 max-w-screen-2xl mx-auto w-full px-4 pt-3 pb-4 gap-3">
          <div className="flex items-center gap-1 border-b border-nhs-grey-4">
            <button
              onClick={() => setTab(prevTabRef.current === 'account' ? 'inspector' : prevTabRef.current)}
              className="px-4 py-2 text-sm font-medium rounded-t transition-colors text-nhs-grey-2 hover:text-nhs-blue"
            >
              ← Back
            </button>
            <button className="px-4 py-2 text-sm font-medium rounded-t bg-white border border-b-white border-nhs-grey-4 text-nhs-blue -mb-px">
              My Account
            </button>
          </div>
          <div className="flex-1 min-h-0 bg-white rounded-lg border border-nhs-grey-4 overflow-hidden">
            <AccountPage />
          </div>
        </main>
      ) : tab === 'patients' ? (
        <main className="flex-1 flex flex-col min-h-0 max-w-screen-2xl mx-auto w-full px-4 pt-3 pb-4 gap-3">
          <div className="flex items-center gap-1 border-b border-nhs-grey-4">
            <button
              onClick={() => setTab('inspector')}
              className="px-4 py-2 text-sm font-medium rounded-t transition-colors text-nhs-grey-2 hover:text-nhs-blue"
            >
              ← {loaded ? 'Inspector view' : 'Load a bundle'}
            </button>
            <button className="px-4 py-2 text-sm font-medium rounded-t bg-white border border-b-white border-nhs-grey-4 text-nhs-blue -mb-px">
              Shared Patients
            </button>
          </div>
          <div className="flex-1 min-h-0 bg-white rounded-lg border border-nhs-grey-4 overflow-hidden">
            <SharedPatientsView onLoadDraft={handleLoadSharedDraft} />
          </div>
        </main>
      ) : tab === 'app-guide' ? (
        <main className="flex-1 flex flex-col min-h-0 max-w-screen-2xl mx-auto w-full px-4 pt-3 pb-4 gap-3">
          <div className="flex items-center gap-1 border-b border-nhs-grey-4">
            <button
              onClick={() => setTab(prevTabRef.current === 'app-guide' ? 'inspector' : prevTabRef.current)}
              className="px-4 py-2 text-sm font-medium rounded-t transition-colors text-nhs-grey-2 hover:text-nhs-blue"
            >
              ← Back
            </button>
            <button className="px-4 py-2 text-sm font-medium rounded-t bg-white border border-b-white border-nhs-grey-4 text-nhs-blue -mb-px">
              App Guide
            </button>
          </div>
          <div className="flex-1 min-h-0 bg-white rounded-lg border border-nhs-grey-4 overflow-hidden">
            <AppGuideView initialPage={guidePage} initialAnchor={guideAnchor} />
          </div>
        </main>
      ) : tab === 'training' ? (
        <main className="flex-1 flex flex-col min-h-0 max-w-screen-2xl mx-auto w-full px-4 pt-3 pb-4 gap-3">
          <div className="flex items-center gap-1 border-b border-nhs-grey-4">
            <button
              onClick={() => setTab(prevTabRef.current === 'training' ? 'inspector' : prevTabRef.current)}
              className="px-4 py-2 text-sm font-medium rounded-t transition-colors text-nhs-grey-2 hover:text-nhs-blue"
            >
              ← Back
            </button>
            {(['inspector', 'clinical', 'record-viewer', 'raw', 'validation'] as ActiveTab[]).filter(() => !!loaded).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className="px-4 py-2 text-sm font-medium rounded-t transition-colors capitalize text-nhs-grey-2 hover:text-nhs-blue"
              >
                {t === 'clinical' ? 'Clinical View' : t === 'record-viewer' ? 'Record Viewer' : t === 'raw' ? 'Raw Source' : t === 'validation' ? 'Validation' : 'Inspector'}
              </button>
            ))}
            <button className="px-4 py-2 text-sm font-medium rounded-t bg-white border border-b-white border-nhs-grey-4 text-nhs-blue -mb-px">
              Training
            </button>
          </div>
          <div className="flex-1 min-h-0 bg-white rounded-lg border border-nhs-grey-4 overflow-hidden">
            <TrainingView initialPage={trainingPage} onNavigate={setTrainingPage} onLoadExample={handleLoadExample} />
          </div>
        </main>
      ) : tab === 'tools' ? (
        <main className="flex-1 flex flex-col min-h-0 max-w-screen-2xl mx-auto w-full px-4 pt-3 pb-4 gap-3">
          <div className="flex items-center gap-1 border-b border-nhs-grey-4">
            <button
              onClick={() => setTab(prevTabRef.current === 'tools' ? 'inspector' : prevTabRef.current)}
              className="px-4 py-2 text-sm font-medium rounded-t transition-colors text-nhs-grey-2 hover:text-nhs-blue"
            >
              ← Back
            </button>
            <button className="px-4 py-2 text-sm font-medium rounded-t bg-white border border-b-white border-nhs-grey-4 text-nhs-blue -mb-px">
              Tools
            </button>
          </div>
          <div className="flex-1 min-h-0 bg-white rounded-lg border border-nhs-grey-4 overflow-hidden">
            <ToolsView />
          </div>
        </main>
      ) : !loaded ? (
        /* Home screen */
        <main className="flex-1 overflow-y-auto p-6">
          <div className="max-w-5xl mx-auto space-y-6">
            <div className="text-center">
              <h2 className="text-xl font-semibold text-nhs-grey-1 dark:text-ink">Get started</h2>
              <p className="text-sm text-nhs-grey-3 dark:text-muted mt-1">
                Open a bundle, create a new record, or explore the training guides
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
              {/* Open a bundle */}
              <section className="lg:col-span-2 bg-white dark:bg-canvas rounded-xl border border-nhs-grey-4 dark:border-line p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="shrink-0 w-9 h-9 rounded-lg bg-blue-50 dark:bg-accent-soft text-nhs-blue flex items-center justify-center">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-semibold text-nhs-grey-1 dark:text-ink">Open a bundle</h3>
                    <p className="text-xs text-nhs-grey-3 dark:text-muted">FHIR STU3 · JSON or XML · Access Record Structured</p>
                  </div>
                </div>

                <div data-tour="home-file-upload">
                  <FileUpload onLoad={handleFileUploadLoad} />
                </div>

                <div data-tour="home-paste-json" className="space-y-2">
                  <div className="flex items-center gap-2">
                    <label htmlFor="paste-json" className="text-xs font-medium text-nhs-grey-2 dark:text-muted uppercase tracking-wide">
                      Paste FHIR JSON
                    </label>
                    <InfoHint topic="home.paste-json" />
                  </div>
                  <textarea
                    id="paste-json"
                    value={pasteText}
                    onChange={e => setPasteText(e.target.value)}
                    placeholder="Paste a FHIR Bundle, partial bundle, or individual resource (JSON)…"
                    rows={6}
                    className="w-full rounded-lg border border-nhs-grey-4 dark:border-line-strong bg-white dark:bg-surface p-3 font-mono text-xs text-nhs-grey-1 dark:text-ink placeholder-nhs-grey-3 focus:border-nhs-blue focus:outline-none focus:ring-1 focus:ring-nhs-blue resize-y"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={handleLoadPasted}
                      disabled={!pasteText.trim()}
                      className="flex-1 py-2 px-4 bg-nhs-blue text-white rounded-lg text-sm font-medium hover:bg-nhs-dark-blue transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Load pasted content
                    </button>
                    <button
                      onClick={() => setPasteText('')}
                      disabled={!pasteText}
                      className="py-2 px-4 border border-nhs-grey-4 dark:border-line-strong text-nhs-grey-2 dark:text-ink-2 rounded-lg text-sm hover:border-nhs-grey-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {parseError && (
                  <div className="p-3 bg-red-50 dark:bg-bad-bg border border-red-300 dark:border-bad-line rounded text-sm text-nhs-red dark:text-bad">
                    <strong>Parse error:</strong> {parseError}
                  </div>
                )}

                <div className="border-t border-nhs-grey-4 dark:border-line pt-4 space-y-2" data-tour="home-sample-data">
                  <p className="text-xs font-medium text-nhs-grey-2 dark:text-muted uppercase tracking-wide">Sample data</p>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleLoadFullSample}
                      className="flex-1 py-2.5 px-4 bg-nhs-blue text-white rounded-lg text-sm font-medium hover:bg-nhs-dark-blue transition-colors"
                    >
                      Load full GP Connect sample
                      <span className="ml-2 opacity-75 text-xs font-normal">all domains · 2.4 MB</span>
                    </button>
                    <InfoHint topic="home.sample-full" className="text-nhs-grey-2 dark:text-muted" />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleLoadSample}
                      className="flex-1 py-2 px-4 border border-nhs-grey-4 dark:border-line-strong text-nhs-grey-2 dark:text-ink-2 rounded-lg text-sm hover:border-nhs-blue hover:text-nhs-blue transition-colors"
                    >
                      Load small GP Connect sample
                    </button>
                    <InfoHint topic="home.sample-meds" className="text-nhs-grey-2 dark:text-muted" />
                  </div>
                  <p className="text-xs text-nhs-grey-3 dark:text-muted">
                    Full sample covers all clinical domains: Medications, Allergies, Problems, Consultations, Immunisations, Investigations, Referrals, Diary Entries &amp; Coded Data
                  </p>
                </div>
              </section>

              {/* Create a record + Training + Tools */}
              <div className="flex flex-col gap-5">
                <section className="bg-white dark:bg-canvas rounded-xl border border-nhs-grey-4 dark:border-line p-6 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="shrink-0 w-9 h-9 rounded-lg bg-blue-50 dark:bg-accent-soft text-nhs-blue flex items-center justify-center">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v6m3-3H9m4.5 8.25a8.25 8.25 0 100-16.5 8.25 8.25 0 000 16.5z" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-semibold text-nhs-grey-1 dark:text-ink">Create a record</h3>
                      <p className="text-xs text-nhs-grey-3 dark:text-muted">Compose a new patient, or reuse one your team has built</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setTab('builder')}
                    data-tour="home-builder"
                    className="w-full py-2.5 px-4 bg-nhs-blue text-white rounded-lg text-sm font-medium hover:bg-nhs-dark-blue transition-colors"
                  >
                    Build a patient record →
                  </button>
                  {isAuthEnabled && (
                    <button
                      onClick={() => setTab('patients')}
                      data-tour="home-shared-patients"
                      className="w-full py-2 px-4 border border-nhs-grey-4 dark:border-line-strong text-nhs-grey-2 dark:text-ink-2 rounded-lg text-sm hover:border-nhs-blue hover:text-nhs-blue transition-colors"
                    >
                      Shared patients →
                    </button>
                  )}
                </section>

                <section className="bg-white dark:bg-canvas rounded-xl border border-nhs-grey-4 dark:border-line p-6 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="shrink-0 w-9 h-9 rounded-lg bg-blue-50 dark:bg-accent-soft text-nhs-blue flex items-center justify-center">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-semibold text-nhs-grey-1 dark:text-ink">Training</h3>
                      <p className="text-xs text-nhs-grey-3 dark:text-muted">GP Connect FHIR STU3 domain guides — no bundle needed</p>
                    </div>
                  </div>
                  <button
                    onClick={() => { prevTabRef.current = 'inspector'; setTrainingPage(null); setTab('training') }}
                    className="w-full py-2.5 px-4 bg-nhs-blue text-white rounded-lg text-sm font-medium hover:bg-nhs-dark-blue transition-colors"
                  >
                    View training resources →
                  </button>
                </section>

                <section className="bg-white dark:bg-canvas rounded-xl border border-nhs-grey-4 dark:border-line p-6 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="shrink-0 w-9 h-9 rounded-lg bg-blue-50 dark:bg-accent-soft text-nhs-blue flex items-center justify-center">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-semibold text-nhs-grey-1 dark:text-ink">Tools</h3>
                      <p className="text-xs text-nhs-grey-3 dark:text-muted">Standalone utilities for working with FHIR data</p>
                    </div>
                  </div>
                  <button
                    onClick={() => { prevTabRef.current = 'inspector'; setTab('tools') }}
                    className="w-full py-2.5 px-4 bg-nhs-blue text-white rounded-lg text-sm font-medium hover:bg-nhs-dark-blue transition-colors"
                  >
                    Open tools →
                  </button>
                </section>
              </div>
            </div>

            <FileHistoryPanel onOpen={handleLoad} />
          </div>
        </main>
      ) : (
        /* Main workspace */
        <main className={`flex-1 flex flex-col w-full p-4 gap-4 min-h-0 ${tab !== 'inspector' ? 'max-w-screen-2xl mx-auto' : ''}`}>
          {/* Tabs */}
          <div className="flex gap-1 border-b border-nhs-grey-4">
            {loadedFromBuilder && (
              <button
                onClick={() => setTab('builder')}
                className="px-4 py-2 text-sm font-medium rounded-t transition-colors text-nhs-grey-2 hover:text-nhs-blue border-r border-nhs-grey-4 mr-1"
              >
                ← Build a Record
              </button>
            )}
            {(['inspector', 'clinical', 'record-viewer', 'raw', 'validation', 'training', 'app-guide'] as ActiveTab[]).map(t => (
              <button
                key={t}
                onClick={() => {
                  if (t === 'training') { prevTabRef.current = tab; setTrainingPage(null) }
                  if (t === 'app-guide') { prevTabRef.current = tab; setGuidePage(null); setGuideAnchor(null) }
                  setTab(t)
                }}
                className={`px-4 py-2 text-sm font-medium rounded-t transition-colors capitalize ${
                  tab === t
                    ? 'bg-white border border-b-white border-nhs-grey-4 text-nhs-blue -mb-px'
                    : 'text-nhs-grey-2 hover:text-nhs-blue'
                }`}
              >
                {t === 'clinical' ? 'Clinical View' : t === 'record-viewer' ? 'Record Viewer' : t === 'raw' ? 'Raw Source' : t === 'validation' ? 'Validation' : t === 'inspector' ? 'Inspector' : t === 'app-guide' ? 'App Guide' : 'Training'}
                {t === 'validation' && loaded.validation.issues.some(i => i.severity === 'error') && (
                  <span className="ml-1.5 px-1.5 py-0.5 text-xs bg-nhs-red text-white rounded-full">
                    {loaded.validation.issues.filter(i => i.severity === 'error').length}
                  </span>
                )}
                {t === 'validation' && !loaded.validation.issues.some(i => i.severity === 'error') && loaded.validation.issues.some(i => i.severity === 'warning') && (
                  <span className="ml-1.5 px-1.5 py-0.5 text-xs bg-nhs-yellow text-nhs-grey-1 rounded-full">
                    {loaded.validation.issues.filter(i => i.severity === 'warning').length}
                  </span>
                )}
              </button>
            ))}
          </div>

          {checkingSnomed && <SnomedCheckingBanner />}

          {/* Tab panels */}
          <div className={`flex-1 min-h-0 ${tab === 'inspector' ? 'overflow-hidden' : 'overflow-auto'}`}>
            {tab === 'clinical' && (
              <div className="rounded-lg border border-nhs-grey-4 h-full overflow-hidden">
                <ClinicalView record={loaded.record} onJumpToSource={handleJumpToSource} onViewRecordFhir={handleViewRecordFhir} onOpenTraining={handleOpenTraining} />
              </div>
            )}

            {tab === 'record-viewer' && (
              <div className="rounded-lg border border-nhs-grey-4 h-full overflow-hidden">
                <Suspense fallback={<div className="p-4 text-sm text-nhs-grey-3">Loading…</div>}>
                  <RecordViewer record={loaded.record} />
                </Suspense>
              </div>
            )}

            {tab === 'inspector' && (
              <div className="h-full">
                <InspectorView
                  record={loaded.record}
                  source={showOriginalSource && loaded.originalSource ? loaded.originalSource : loaded.source}
                  format={loaded.format}
                  jumpToId={jumpToId}
                  onJumpHandled={() => setJumpToId(null)}
                  jumpToRecord={jumpToRecord}
                  onRecordJumpHandled={() => setJumpToRecord(null)}
                  onOpenTraining={handleOpenTraining}
                  hasOriginalSource={!!loaded.originalSource}
                  showOriginalSource={showOriginalSource}
                  onToggleOriginalSource={() => setShowOriginalSource(v => !v)}
                />
              </div>
            )}

            {tab === 'raw' && (
              <div className="bg-white rounded-lg border border-nhs-grey-4 h-full flex flex-col overflow-hidden">
                <RawSourceViewer
                  source={showOriginalSource && loaded.originalSource ? loaded.originalSource : loaded.source}
                  format={loaded.format}
                  filename={loaded.filename}
                  hasOriginalSource={!!loaded.originalSource}
                  showOriginalSource={showOriginalSource}
                  onToggleOriginalSource={() => setShowOriginalSource(v => !v)}
                />
              </div>
            )}

            {tab === 'validation' && (
              <div className="bg-white rounded-lg border border-nhs-grey-4 h-full overflow-hidden p-4">
                <ValidationPanel
                  result={loaded.validation}
                  source={loaded.source}
                  format={loaded.format}
                  onJumpToSource={handleJumpToSource}
                  onCleanRefs={() => {
                    const parsed = parseBundle(loaded.source)
                    if (!parsed.ok) return
                    const { bundle: cleaned } = cleanDanglingRefs(parsed.data)
                    const cleanedJson = JSON.stringify(cleaned, null, 2)
                    // Download the cleaned file so it's permanently saved
                    downloadJson(cleanedJson, loaded.filename.replace(/\.(json|xml)$/i, '') + '-cleaned.json')
                    // Also reload the cleaned version into the viewer
                    handleLoad(cleanedJson, loaded.filename)
                    setTab('validation')
                  }}
                />
              </div>
            )}
          </div>
        </main>
      )}

      <footer className="shrink-0 border-t border-nhs-grey-4 bg-white py-2 px-4">
        <p className="text-xs text-center text-nhs-grey-3">
          GP Connect Demonstrator · FHIR STU3 · Not a clinical system · For testing and demonstration purposes only
        </p>
      </footer>

      {degradePrompt && (
        <SnomedDegradePrompt
          invalidRefs={degradePrompt.invalidRefs}
          onKeepOriginal={handleKeepOriginalOnImport}
          onTransferDegrade={handleTransferDegradeOnImport}
        />
      )}
    </div>
    </GuideNavProvider>
  )
}

// Keyed on the signed-in user so that signing out (or a different user
// signing in on the same browser) remounts the workspace with empty state —
// the previously loaded bundle, pasted text and shared draft never carry
// over to the next session. Token refreshes keep the same id, so they don't.
function SessionScopedContent() {
  const { user } = useAuth()
  return <AppContent key={user?.id ?? 'signed-out'} />
}

export default function App() {
  return (
    <AuthProvider>
      <OnboardingProvider>
        <SessionScopedContent />
      </OnboardingProvider>
    </AuthProvider>
  )
}
