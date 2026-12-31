// Records in a draft that one resource can reference by _tempId, by the FHIR
// resource type each becomes. Used by forms to offer choices and by
// generators to turn a chosen _tempId back into a reference.

import type { DraftRecord, DraftReferral } from './types'

export type RefKind =
  | 'Patient'
  | 'Organization'
  | 'Practitioner'
  | 'ReferralRequest'
  | 'ProcedureRequest'
  | 'DocumentReference'
  | 'DiagnosticReport'
  | 'Observation'

export interface RefOption {
  tempId: string
  kind: RefKind
  label: string
  /** Confidential records are left out of the bundle, so a reference to one is dropped */
  confidential?: boolean
}

const personName = (p: { prefix?: string; givenName?: string; familyName?: string }) =>
  [p.prefix, p.givenName, p.familyName].filter(Boolean).join(' ')

const withDate = (label: string, date?: string) => (date ? `${label} (${date})` : label)

function optionsOf(draft: DraftRecord, kind: RefKind): RefOption[] {
  switch (kind) {
    case 'Patient':
      return [{ tempId: draft.patient._tempId, kind, label: `${personName(draft.patient) || 'Patient'} (patient)` }]
    case 'Organization':
      return [
        { tempId: draft.organisation._tempId, kind, label: `${draft.organisation.name || 'Practice'} (practice)` },
        ...(draft.organisations ?? []).map(o => ({
          tempId: o._tempId, kind, label: o.name || o.odsCode || 'Unnamed organisation',
        })),
      ]
    case 'Practitioner':
      return draft.practitioners.map(p => ({ tempId: p._tempId, kind, label: personName(p) || 'Unnamed practitioner' }))
    case 'ReferralRequest':
      return draft.referrals.map(r => ({
        tempId: r._tempId, kind, confidential: r.confidential,
        label: withDate(r.recipientName || r.specialtyTerm || r.reasons?.[0]?.term || r.description || 'Referral', r.date),
      }))
    case 'ProcedureRequest':
      return draft.diaryEntries.map(d => ({
        tempId: d._tempId, kind, confidential: d.confidential,
        label: withDate(d.description || 'Diary entry', d.date),
      }))
    case 'DocumentReference':
      return draft.documents.map(d => ({
        tempId: d._tempId, kind, confidential: d.confidential,
        label: withDate(d.description || d.type || 'Document', d.indexedDate),
      }))
    case 'DiagnosticReport':
      return draft.investigations.map(i => ({
        tempId: i._tempId, kind, confidential: i.confidential,
        label: withDate(i.name || 'Investigation', i.date),
      }))
    case 'Observation':
      return draft.codedData.map(c => ({
        tempId: c._tempId, kind, confidential: c.confidential,
        label: withDate(c.description || 'Coded entry', c.date),
      }))
  }
}

export function refOptions(draft: DraftRecord, kinds: RefKind[]): RefOption[] {
  return kinds.flatMap(k => optionsOf(draft, k))
}

/** The option a _tempId names among the given kinds, if it still exists. */
export function findRef(draft: DraftRecord, tempId: string | undefined, kinds: RefKind[]): RefOption | undefined {
  if (!tempId) return undefined
  return refOptions(draft, kinds).find(o => o.tempId === tempId)
}

/** A name for a referral: its first recipient, else its specialty or reason. */
export function referralTitle(draft: DraftRecord, referral: DraftReferral): string | undefined {
  const firstRecipient = (referral.recipientTempIds ?? [])
    .map(t => findRef(draft, t, ['Organization', 'Practitioner']))
    .find(Boolean)
  return firstRecipient?.label || referral.recipientName || referral.specialtyTerm || referral.reasons?.[0]?.term || undefined
}
