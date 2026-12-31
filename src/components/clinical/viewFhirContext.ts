import { createContext } from 'react'

/** Shows a record's own FHIR, for the "View FHIR" link on its selected row. */
export const ViewFhirContext = createContext<((id: string) => void) | undefined>(undefined)
