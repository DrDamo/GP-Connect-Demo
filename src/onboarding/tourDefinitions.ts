// Every tutorial in the app. A "page tour" runs by itself the first time someone
// reaches a page and covers its main features. A "feature tutorial" goes deeper
// into one part of a page and is offered when the pointer rests on it.
// `target` and `trigger` are data-tour attribute values.

/** The page on screen: an App tab, or 'home' when no record is loaded. */
export type PageId =
  | 'home' | 'clinical' | 'record-viewer' | 'inspector' | 'raw' | 'validation'
  | 'training' | 'builder' | 'patients' | 'account' | 'app-guide' | 'tools'

/** Acknowledging the training disclaimer is remembered as a hint under this id. */
export const TRAINING_DISCLAIMER_ID = 'training-nhs-disclaimer'

export interface TourStep {
  target: string
  title: string
  body: string
  placement?: 'top' | 'bottom' | 'left' | 'right'
}

export interface TourDefinition {
  /** Saved against the user's account, so don't rename one once released. */
  id: string
  label: string
  steps: TourStep[]
}

export interface FeatureTutorial extends TourDefinition {
  trigger: string
  pages: PageId[]
}

export const PAGE_TOURS: Record<PageId, TourDefinition> = {
  home: {
    id: 'home',
    label: 'Getting started',
    steps: [
      { target: 'home-file-upload', title: 'Load a patient record', body: 'Drag a GP Connect FHIR file here, or click to browse. Accepts JSON or XML bundles.', placement: 'right' },
      { target: 'home-paste-json', title: 'Or paste JSON directly', body: 'Got FHIR JSON on your clipboard? Paste a whole bundle, part of one or a single resource into this box.', placement: 'right' },
      { target: 'home-sample-data', title: 'Try it with sample data', body: 'No file handy? Load the full GP Connect sample, or the small one, to explore straight away.', placement: 'right' },
      { target: 'home-builder', title: 'Build a test patient', body: 'Make a fully synthetic GP Connect patient from scratch in the Record Builder.', placement: 'left' },
      { target: 'home-shared-patients', title: 'Shared patients', body: 'Synthetic patients your organisation has saved for the whole team to reuse.', placement: 'left' },
      { target: 'header-help', title: 'Help is always here', body: 'Replay the tutorial for any page from this button, or open the App Guide.', placement: 'bottom' },
    ],
  },
  clinical: {
    id: 'clinical-view',
    label: 'Clinical View basics',
    steps: [
      { target: 'clinical-patient-banner', title: 'Your patient', body: 'This bar always shows who you’re looking at. Click it to expand contact and registration details.' },
      { target: 'clinical-domain-nav', title: 'Clinical areas', body: 'Each item is a different clinical area. The number shows how many records it holds.', placement: 'right' },
      { target: 'clinical-domain-content', title: 'Click a row to open it', body: 'Rows expand in place to show full detail: clinician, organisation, dates and linked records. The selected row has a View FHIR link.', placement: 'top' },
      { target: 'clinical-training-link', title: 'Want the FHIR background?', body: 'Opens the training guide for this clinical area.', placement: 'left' },
    ],
  },
  inspector: {
    id: 'inspector',
    label: 'Inspector basics',
    steps: [
      { target: 'inspector-domain-nav', title: 'Record on the left', body: 'The same clinical areas as Clinical View. Select a row to see where it comes from.', placement: 'right' },
      { target: 'inspector-source-pane', title: 'FHIR on the right', body: 'The matching resource is highlighted here. View FHIR on the selected row brings you back to it.', placement: 'left' },
      { target: 'inspector-search', title: 'Search the source', body: 'Find text anywhere in the file. Enter and Shift+Enter move between matches.' },
    ],
  },
  'record-viewer': {
    id: 'record-viewer',
    label: 'Record Viewer basics',
    steps: [
      { target: 'rv-banner', title: 'Patient banner', body: 'A second view of the same record, built on the Common User Interface library, with the patient and their allergies at the top.' },
      { target: 'rv-nav', title: 'Record sections', body: 'Move between the sections of the record here.', placement: 'right' },
      { target: 'rv-content', title: 'Section detail', body: 'Entries tagged Not for PFS, transfer-degraded or inactive are marked as such.', placement: 'left' },
    ],
  },
  raw: {
    id: 'raw-source',
    label: 'Raw Source basics',
    steps: [
      { target: 'raw-source', title: 'The whole file', body: 'Exactly what was loaded, with nothing filtered out. To jump to one item’s FHIR, use the Inspector.', placement: 'top' },
      { target: 'raw-toolbar', title: 'Tools for the file', body: 'Copy the whole file, search it, or turn on indent guides.' },
    ],
  },
  validation: {
    id: 'validation',
    label: 'Validation basics',
    steps: [
      { target: 'validation-summary', title: 'At a glance', body: 'Whether the bundle is structurally valid, with counts of errors, warnings and passed checks.' },
      { target: 'validation-counts', title: 'What’s in the bundle', body: 'How many of each FHIR resource type the file holds.' },
      { target: 'validation-issues', title: 'The findings', body: 'Grouped by severity, then by type. Open a group to see where each one is.', placement: 'top' },
    ],
  },
  training: {
    id: 'training',
    label: 'Training basics',
    steps: [
      { target: 'training-page', title: 'Training guides', body: 'How GP Connect models each clinical area and API in FHIR STU3. Pick a tile to read its guide. No record needs to be loaded.', placement: 'top' },
    ],
  },
  builder: {
    id: 'builder',
    label: 'Record Builder basics',
    steps: [
      { target: 'builder-domain-nav', title: 'Record sections', body: 'Build a synthetic patient section by section. Badges show how many entries you’ve added.', placement: 'right' },
      { target: 'builder-auto-populate', title: 'Auto-populate', body: 'Fills the whole record with randomised test data, which you can then edit.' },
      { target: 'builder-preview', title: 'Preview first', body: 'Shows the FHIR your draft produces, with any validation errors.' },
      { target: 'builder-load-into-viewer', title: 'Load into viewer', body: 'Opens your synthetic patient in the Inspector and Clinical View.' },
      { target: 'builder-save-shared', title: 'Save for your organisation', body: 'Puts the draft in Shared Patients. Saving again updates it and raises its version number.' },
    ],
  },
  patients: {
    id: 'shared-patients',
    label: 'Shared Patients basics',
    steps: [
      { target: 'patients-list', title: 'Your organisation’s patients', body: '“Load into builder” opens one as an editable draft. The version, author and date show which copy is newest. The bin deletes it for everyone.', placement: 'top' },
      { target: 'patients-refresh', title: 'Refresh', body: 'Picks up records your colleagues have saved since you opened this page.', placement: 'left' },
    ],
  },
  account: {
    id: 'account',
    label: 'My Account basics',
    steps: [
      { target: 'account-details', title: 'Your details', body: 'Your name and other details, which members of your organisation can see.' },
      { target: 'account-security', title: 'Password', body: 'Change your password here.', placement: 'top' },
      { target: 'account-tutorials', title: 'Tutorials', body: 'See every tutorial, and choose which to show again.', placement: 'top' },
    ],
  },
  'app-guide': {
    id: 'app-guide',
    label: 'App Guide basics',
    steps: [
      { target: 'guide-nav', title: 'Guide pages', body: 'How to use each part of the app. For GP Connect and FHIR knowledge, use Training.', placement: 'right' },
    ],
  },
  tools: {
    id: 'tools',
    label: 'Tools basics',
    steps: [
      { target: 'tools-page', title: 'Standalone tools', body: 'Utilities that work without a loaded record. Open a card to use one.', placement: 'top' },
    ],
  },
}

export const FEATURE_TUTORIALS: FeatureTutorial[] = [
  {
    id: 'feature.recent-files', label: 'Recent files', trigger: 'recent-files', pages: ['home'],
    steps: [{ target: 'recent-files', title: 'Recent files', body: 'Records you’ve opened are listed here so you can reopen them without finding the file again. You can remove any entry.', placement: 'top' }],
  },
  {
    id: 'feature.search', label: 'Searching a section', trigger: 'section-search', pages: ['clinical', 'inspector'],
    steps: [{ target: 'section-search', title: 'Search looks inside rows', body: 'It matches everything in a record, including detail only shown when the row is open, such as dosage notes or a prescriber. Open a match to see why it matched.' }],
  },
  {
    id: 'feature.medications', label: 'Medications', trigger: 'domain-medications', pages: ['clinical'],
    steps: [
      { target: 'medications-sub-tabs', title: 'Prescription types', body: 'Acute, Repeat, Repeat Dispensing and Prescribed Elsewhere. “Past” gathers everything no longer current, still grouped by type.' },
      { target: 'domain-medications', title: 'Issues and detail', body: 'Open a row for its issues. “Show detail” covers the prescription, and each issue has its own Detail button.', placement: 'top' },
    ],
  },
  {
    id: 'feature.problems', label: 'Problems', trigger: 'domain-problems', pages: ['clinical'],
    steps: [{ target: 'domain-problems', title: 'Active, past and related', body: 'Problems are split into active, significant past and minor past. A ▸ beside one means related problems are grouped under it.', placement: 'top' }],
  },
  {
    id: 'feature.consultations', label: 'Consultations', trigger: 'domain-consultations', pages: ['clinical'],
    steps: [{ target: 'domain-consultations', title: 'Topics, categories and items', body: 'An open consultation shows each topic, its categories and their items. Click an item’s coloured badge to go to that record, or the card to see its FHIR.', placement: 'top' }],
  },
  {
    id: 'feature.investigations', label: 'Investigations', trigger: 'domain-investigations', pages: ['clinical'],
    steps: [{ target: 'domain-investigations', title: 'Reading results', body: 'Red is high, blue is low, green is normal and amber is other abnormal. A “Degrade” badge is about how the data was transferred, not the patient.', placement: 'top' }],
  },
  {
    id: 'feature.lists', label: 'Lists', trigger: 'domain-lists', pages: ['clinical'],
    steps: [{ target: 'domain-lists', title: 'FHIR Lists', body: 'The Lists the record uses to group entries by clinical area and to link them together. Open one to see what it contains.', placement: 'top' }],
  },
  {
    id: 'feature.supporting-resources', label: 'Supporting resources', trigger: 'domain-supporting-resources', pages: ['clinical'],
    steps: [{ target: 'domain-supporting-resources', title: 'People, places and products', body: 'Practitioners, organisations, locations and medications the record refers to. Select one to see what references it.', placement: 'top' }],
  },
  {
    id: 'feature.references', label: 'Referenced resources', trigger: 'referenced-resources', pages: ['clinical', 'inspector'],
    steps: [{ target: 'referenced-resources', title: 'What this entry points to', body: 'Each person, place or record can be opened here. “Not included in this bundle” means the file didn’t contain it.', placement: 'top' }],
  },
  {
    id: 'feature.visualise', label: 'Visualise', trigger: 'visualise', pages: ['clinical', 'inspector'],
    steps: [{ target: 'visualise', title: 'See how it connects', body: 'Draws this entry and the resources linked to it. Choose between views, hide kinds of line, and click a box to reach the record or its FHIR.' }],
  },
  {
    id: 'feature.source-pane', label: 'Working with FHIR source', trigger: 'inspector-source-pane', pages: ['inspector'],
    steps: [
      { target: 'inspector-source-pane', title: 'Select any text', body: 'A small menu offers Copy and Search. Select a SNOMED CT code on its own and it can look the code up too.', placement: 'left' },
      { target: 'inspector-source-tools', title: 'Guides and sections', body: '“Indent” adds guide lines. When an item spans several resources, arrows appear here to step through them.' },
    ],
  },
  {
    id: 'feature.profile-validation', label: 'Profile validation', trigger: 'validation-profile', pages: ['validation'],
    steps: [{ target: 'validation-profile', title: 'Check against the profiles', body: 'Runs the HL7 validator with the GP Connect and CareConnect profiles. A full record usually takes 30–60 seconds. Click a resource in the results to see its FHIR.' }],
  },
  {
    id: 'feature.degrades', label: 'SNOMED code degrades', trigger: 'validation-degrades', pages: ['validation'],
    steps: [{ target: 'validation-degrades', title: 'Degraded codes', body: 'Each code this app didn’t recognise is listed with the original and, if it was converted, what it became.', placement: 'top' }],
  },
  {
    id: 'feature.builder-medications', label: 'Adding medications', trigger: 'builder-form-medications', pages: ['builder'],
    steps: [{ target: 'builder-form-medications', title: 'dm+d coding', body: 'The medication picker searches dm+d as you type and switches between generic (VMP) and branded (AMP). You can still type free text.', placement: 'left' }],
  },
  {
    id: 'feature.builder-consultations', label: 'Building consultations', trigger: 'builder-form-consultations', pages: ['builder'],
    steps: [{ target: 'builder-form-consultations', title: 'Topics, categories, items', body: 'Add a topic, then categories such as History or Plan, then free-text or coded items. You can also link records you’ve built elsewhere.', placement: 'left' }],
  },
  {
    id: 'feature.builder-referrals', label: 'Building referrals', trigger: 'builder-form-referrals', pages: ['builder'],
    steps: [{ target: 'builder-form-referrals', title: 'GP Connect referrals', body: 'Set the type, specialty, priority, reasons, requester and recipients, and link problems or earlier referrals. Coded fields search SNOMED CT.', placement: 'left' }],
  },
  {
    id: 'feature.builder-lists', label: 'Generated lists', trigger: 'builder-form-lists', pages: ['builder'],
    steps: [{ target: 'builder-form-lists', title: 'Lists build themselves', body: 'These are generated from the rest of your record, so they can’t be edited directly.', placement: 'left' }],
  },
  {
    id: 'feature.training-notes', label: 'Training notes', trigger: 'training-notes', pages: ['training'],
    steps: [{ target: 'training-notes', title: 'Notes for your organisation', body: 'Add notes to a guide for your colleagues to see.', placement: 'top' }],
  },
  {
    id: 'feature.code-checker', label: 'SNOMED CT Code Checker', trigger: 'code-checker', pages: ['tools'],
    steps: [{ target: 'code-checker', title: 'Check a list of codes', body: 'Paste codes, or import Excel, CSV, TSV or text. Results show which exist, which are inactive and their terms, and can be exported as CSV.', placement: 'top' }],
  },
]

export const TOURS: Record<string, TourDefinition> = Object.fromEntries(
  [...Object.values(PAGE_TOURS), ...FEATURE_TUTORIALS].map(t => [t.id, t]),
)
