import { useState } from 'react'
import type { DraftRecord, DraftReferral } from '../types'
import type { DraftAction } from '../hooks/useDraftRecord'
import { newTempId } from '../hooks/useDraftRecord'
import { Field } from './shared/FormField'
import { DateField } from './shared/DateField'
import { isoToDisplay } from './shared/partialDate'
import { SelectField } from './shared/SelectField'
import { SnomedPicker } from './shared/SnomedPicker'
import { CodedTermList } from './shared/CodedTermList'
import { RefChecklist, RefSelect } from './shared/RefPickers'
import { findRef, referralTitle, refOptions } from '../recordRefs'
import { REFERRAL_METHODS, REFERRAL_PRIORITIES, REFERRAL_REASON_TAGS } from '../generate/referralCodes'
import { BuilderModal } from '../components/BuilderModal'
import { DeleteConfirmDialog } from '../components/DeleteConfirmDialog'
import { LinkSection } from './shared/LinkSection'
import { ConfidentialityCheckboxes } from './shared/ConfidentialityCheckboxes'
import { TrashIcon } from '../components/Icons'

// ---------------------------------------------------------------------------
// ReferralForm
// ---------------------------------------------------------------------------

interface Props {
  draft: DraftRecord
  dispatch: React.Dispatch<DraftAction>
}

function priorityBadgeClass(priority: string | undefined): string {
  if (!priority) return 'bg-gray-100 text-gray-600 dark:bg-raised dark:text-ink-2'
  if (['urgent', 'asap', 'stat'].includes(priority))
    return 'bg-amber-100 text-amber-700 dark:bg-warn-bg dark:text-warn'
  return 'bg-blue-100 text-blue-700 dark:bg-accent-soft dark:text-accent'
}

export function ReferralDisplayRow({
  referral,
  draft,
  onEdit,
  onDelete,
}: {
  referral: DraftReferral
  draft: DraftRecord
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="bg-nhs-grey-5 dark:bg-surface border border-nhs-grey-4 dark:border-line-strong rounded-lg mb-2 px-3 py-2 flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-nhs-grey-1 dark:text-ink truncate">
            {referralTitle(draft, referral) || 'Unnamed referral'}
          </span>
          {referral.priority && (
            <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${priorityBadgeClass(referral.priority)}`}>
              {referral.priority}
            </span>
          )}
        </div>
        <div className="text-xs text-nhs-grey-3 mt-0.5 flex items-center gap-2">
          {referral.date && <span>{isoToDisplay(referral.date)}</span>}
          {referral.reasons?.[0]?.term && <span className="truncate">{referral.reasons[0].term}</span>}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0 ml-2">
        <button type="button" onClick={onEdit} className="text-xs border border-nhs-blue text-nhs-blue px-2 py-0.5 rounded hover:bg-blue-50 dark:hover:bg-accent-soft">Edit</button>
        <button type="button" onClick={onDelete} className="text-nhs-red hover:opacity-70 p-0.5" title="Delete">
          <TrashIcon />
        </button>
      </div>
    </div>
  )
}

export function ReferralCard({
  referral,
  draft,
  dispatch,
  isModal,
}: {
  referral: DraftReferral
  draft: DraftRecord
  dispatch: React.Dispatch<DraftAction>
  isModal?: boolean
}) {
  const [open, setOpen] = useState(true)
  const upd = (updates: Partial<DraftReferral>) =>
    dispatch({ type: 'UPDATE_REFERRAL', payload: { _tempId: referral._tempId, updates } })

  const expanded = isModal ? true : open
  const requesterIsPractitioner = findRef(draft, referral.requesterTempId, ['Practitioner']) !== undefined
  const hasRelated = !!(referral.basedOnTempIds?.length || referral.replacesTempIds?.length || referral.groupIdentifierValue)

  return (
    <div className="border border-nhs-grey-4 dark:border-line-strong rounded-lg overflow-hidden mb-2">
      {!isModal && (
        <div className="flex items-center justify-between px-3 py-2 bg-nhs-grey-5 dark:bg-surface">
          <button
            type="button"
            onClick={() => setOpen(o => !o)}
            className="flex items-center gap-2 flex-1 text-left"
          >
            <svg
              className={`w-3.5 h-3.5 text-nhs-grey-3 transition-transform ${open ? 'rotate-180' : ''}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
            <span className="text-sm font-medium text-nhs-grey-1">
              {referralTitle(draft, referral) || 'New referral'}
            </span>
            {referral.priority && (
              <span className="text-xs text-nhs-grey-3">{referral.priority}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'REMOVE_REFERRAL', payload: referral._tempId })}
            className="text-nhs-red hover:opacity-70 p-0.5"
            title="Remove"
          >
            <TrashIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {expanded && (
        <div className="p-3 bg-white dark:bg-canvas space-y-3">
          <p className="text-xs text-nhs-grey-3 dark:text-muted">
            Status (<code>unknown</code>) and intent (<code>order</code>) are fixed by the GP Connect profile.
          </p>

          <div className="grid grid-cols-3 gap-2">
            <DateField label="Date (authored on)" value={referral.date ?? ''} onChange={v => upd({ date: v })} />
            <SelectField
              label="Priority"
              value={referral.priority ?? ''}
              onChange={v => upd({ priority: (v || undefined) as DraftReferral['priority'] })}
              options={REFERRAL_PRIORITIES}
              placeholder="— Select —"
            />
            <SelectField
              label="Referral method"
              value={referral.method ?? ''}
              onChange={v => upd({ method: v || undefined })}
              options={REFERRAL_METHODS}
              placeholder="— Select —"
            />
          </div>

          <CodedTermList
            label="Reason"
            addLabel="Add reason"
            terms={referral.reasons ?? []}
            onChange={reasons => upd({ reasons })}
            semanticTag={REFERRAL_REASON_TAGS}
          />
          <Field label="Description" value={referral.description ?? ''} onChange={v => upd({ description: v })} />

          <div className="grid grid-cols-2 gap-2">
            <SnomedPicker
              label="Referral type"
              value={referral.typeTerm ?? ''}
              code={referral.typeCode}
              subset="referral-type"
              onChange={({ value, code }) => upd({ typeTerm: value, typeCode: code })}
            />
            <SnomedPicker
              label="Specialty"
              value={referral.specialtyTerm ?? ''}
              code={referral.specialtyCode}
              subset="specialty"
              onChange={({ value, code }) => upd({ specialtyTerm: value, specialtyCode: code })}
            />
          </div>
          <CodedTermList
            label="Service requested"
            addLabel="Add service"
            terms={referral.servicesRequested ?? []}
            onChange={servicesRequested => upd({ servicesRequested })}
          />

          <div className="grid grid-cols-3 gap-2">
            <DateField label="Occurrence date" value={referral.occurrenceDate ?? ''} onChange={v => upd({ occurrenceDate: v })} />
            <DateField label="Occurrence start" value={referral.occurrenceStart ?? ''} onChange={v => upd({ occurrenceStart: v })} />
            <DateField label="Occurrence end" value={referral.occurrenceEnd ?? ''} onChange={v => upd({ occurrenceEnd: v })} />
          </div>
          {referral.occurrenceDate && (referral.occurrenceStart || referral.occurrenceEnd) && (
            <p className="text-xs text-warn">Only one occurrence is sent: the start/end period is used and the single date is ignored.</p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <RefSelect
              label="Requester"
              options={refOptions(draft, ['Practitioner', 'Organization', 'Patient'])}
              value={referral.requesterTempId}
              onChange={v => upd({ requesterTempId: v })}
            />
            <RefSelect
              label="On behalf of"
              hint={requesterIsPractitioner ? undefined : '(practitioner requester only)'}
              options={refOptions(draft, ['Organization'])}
              value={referral.onBehalfOfOrgTempId}
              onChange={v => upd({ onBehalfOfOrgTempId: v })}
              disabled={!requesterIsPractitioner}
            />
          </div>

          <RefChecklist
            label="Recipients"
            sideBySide
            options={refOptions(draft, ['Organization', 'Practitioner'])}
            value={referral.recipientTempIds ?? []}
            onChange={ids => upd({ recipientTempIds: ids })}
            emptyText="No organisations or practitioners yet — add them in Admin."
          />
          <Field
            label="Other recipient (name only)"
            value={referral.recipientName ?? ''}
            onChange={v => upd({ recipientName: v })}
          />

          <RefChecklist
            label="Supporting information"
            options={refOptions(draft, ['DocumentReference', 'DiagnosticReport', 'Observation'])}
            value={referral.supportingInfoTempIds ?? []}
            onChange={ids => upd({ supportingInfoTempIds: ids })}
            emptyText="No documents, investigations or coded data yet."
          />

          <div className="space-y-2">
            <Field label="Note" value={referral.associatedText ?? ''} onChange={v => upd({ associatedText: v })} />
            {referral.associatedText && (
              <div className="grid grid-cols-2 gap-2">
                <RefSelect
                  label="Note author"
                  options={refOptions(draft, ['Practitioner'])}
                  value={referral.noteAuthorTempId}
                  onChange={v => upd({ noteAuthorTempId: v })}
                />
                <DateField label="Note date" value={referral.noteDate ?? ''} onChange={v => upd({ noteDate: v })} />
              </div>
            )}
          </div>

          <details className="border-t border-nhs-grey-4 dark:border-line pt-2" open={hasRelated}>
            <summary className="text-xs font-semibold text-nhs-grey-2 dark:text-muted uppercase tracking-wide cursor-pointer">
              Related requests and grouping
            </summary>
            <div className="space-y-3 mt-2">
              <RefChecklist
                label="Based on"
                options={refOptions(draft, ['ReferralRequest', 'ProcedureRequest']).filter(o => o.tempId !== referral._tempId)}
                value={referral.basedOnTempIds ?? []}
                onChange={ids => upd({ basedOnTempIds: ids })}
                emptyText="No other referrals or diary entries yet."
              />
              <RefChecklist
                label="Replaces"
                options={refOptions(draft, ['ReferralRequest']).filter(o => o.tempId !== referral._tempId)}
                value={referral.replacesTempIds ?? []}
                onChange={ids => upd({ replacesTempIds: ids })}
                emptyText="No other referrals yet."
              />
              <div className="grid grid-cols-3 gap-2">
                <Field label="Group identifier" value={referral.groupIdentifierValue ?? ''} onChange={v => upd({ groupIdentifierValue: v })} />
                <Field label="Group identifier system" value={referral.groupIdentifierSystem ?? ''} onChange={v => upd({ groupIdentifierSystem: v })} placeholder="https://…" />
                <RefSelect
                  label="Assigned by"
                  options={refOptions(draft, ['Organization'])}
                  value={referral.groupIdentifierAssignerTempId}
                  onChange={v => upd({ groupIdentifierAssignerTempId: v })}
                />
              </div>
            </div>
          </details>

          <ConfidentialityCheckboxes
            confidential={referral.confidential}
            notForPfs={referral.notForPfs}
            onChange={upd}
          />

          <LinkSection
            draft={draft}
            linkedProblemTempIds={referral.linkedProblemTempIds ?? []}
            linkedConsultationTempId={referral.linkedConsultationTempId}
            onChangeProblemLinks={ids => upd({ linkedProblemTempIds: ids })}
            onChangeConsultationLink={id => upd({ linkedConsultationTempId: id })}
          />
        </div>
      )}
    </div>
  )
}

export function ReferralForm({ draft, dispatch }: Props) {
  const [modalState, setModalState] = useState<{ tempId: string; snapshot: DraftRecord } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  const handleAdd = () => {
    const id = newTempId()
    const snap = structuredClone(draft)
    dispatch({ type: 'ADD_REFERRAL_WITH_ID', payload: id })
    setModalState({ tempId: id, snapshot: snap })
  }

  const handleEdit = (referral: DraftReferral) => {
    const snap = structuredClone(draft)
    setModalState({ tempId: referral._tempId, snapshot: snap })
  }

  const handleDone = () => setModalState(null)

  const handleCancel = () => {
    if (modalState) dispatch({ type: 'LOAD_DRAFT', payload: modalState.snapshot })
    setModalState(null)
  }

  const handleDeleteConfirm = () => {
    if (deleteTarget) {
      dispatch({ type: 'REMOVE_REFERRAL', payload: deleteTarget })
      setDeleteTarget(null)
    }
  }

  const activeReferral = modalState
    ? draft.referrals.find(r => r._tempId === modalState.tempId) ?? null
    : null

  const deleteReferral = deleteTarget
    ? draft.referrals.find(r => r._tempId === deleteTarget) ?? null
    : null

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-medium text-nhs-grey-2">Referrals</span>
        <button
          type="button"
          onClick={handleAdd}
          className="bg-nhs-blue text-white px-3 py-1.5 rounded text-sm font-medium hover:opacity-90 transition-opacity"
        >
          + Add referral
        </button>
      </div>

      {draft.referrals.length === 0 && (
        <p className="text-sm text-nhs-grey-3 mb-3">No referrals added yet.</p>
      )}

      {draft.referrals.map(referral => (
        <ReferralDisplayRow
          key={referral._tempId}
          referral={referral}
          draft={draft}
          onEdit={() => handleEdit(referral)}
          onDelete={() => setDeleteTarget(referral._tempId)}
        />
      ))}

      {modalState && activeReferral && (
        <BuilderModal
          title={referralTitle(draft, activeReferral) ? `Edit: ${referralTitle(draft, activeReferral)}` : 'Add Referral'}
          onDone={handleDone}
          onCancel={handleCancel}
          size="wide"
        >
          <ReferralCard
            referral={activeReferral}
            draft={draft}
            dispatch={dispatch}
            isModal
          />
        </BuilderModal>
      )}

      {deleteTarget && deleteReferral && (
        <DeleteConfirmDialog
          label={referralTitle(draft, deleteReferral) || 'this referral'}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
