// Fixed values and bound value sets of CareConnect-GPC-ReferralRequest-1.

import type { ReferralPriority } from '../types'

export const REFERRAL_PROFILE = 'https://fhir.nhs.uk/STU3/StructureDefinition/CareConnect-GPC-ReferralRequest-1'

/** Fixed by the profile (fixedCode) */
export const REFERRAL_STATUS = 'unknown'
export const REFERRAL_INTENT = 'order'

/** GP Connect cross-care-setting identifier: a UUID that stays with the record */
export const CROSS_CARE_SETTING_IDENTIFIER = 'https://fhir.nhs.uk/Id/cross-care-setting-identifier'

/** GPConnect-RequestPriority-1 (required): codes from http://hl7.org/fhir/request-priority */
export const REFERRAL_PRIORITIES: { value: ReferralPriority; label: string }[] = [
  { value: 'routine', label: 'Routine' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'asap', label: 'ASAP' },
]

export const REFERRAL_METHOD_URL = 'https://fhir.nhs.uk/STU3/StructureDefinition/Extension-GPConnect-ReferralRequestMethod-1'
export const REFERRAL_METHOD_SYSTEM = 'https://fhir.hl7.org.uk/STU3/CodeSystem/CareConnect-ReferralRequestMethod-1'

/** CareConnect-ReferralRequestMethod-1 */
export const REFERRAL_METHODS: { value: string; label: string }[] = [
  { value: '1', label: 'Fax' },
  { value: '2', label: 'Phone' },
  { value: '3', label: 'Secure Messaging' },
  { value: '4', label: 'Secure Email' },
  { value: '5', label: 'Letter' },
  { value: '6', label: 'NHS E-Referral Service' },
  { value: '7', label: 'Self Referral' },
]

/** ReasonForReferralSnCT-1: << 404684003 |Clinical finding| OR << 71388002 |Procedure|,
 *  as the SNOMED picker's semantic-tag filter */
export const REFERRAL_REASON_TAGS = 'finding,procedure'
