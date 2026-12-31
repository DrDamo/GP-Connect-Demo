import { useContext } from 'react'
import { ViewFhirContext } from './viewFhirContext'

export function ViewFhirLink({ id }: { id: string }) {
  const viewFhir = useContext(ViewFhirContext)
  if (!viewFhir) return null
  return (
    <button
      type="button"
      onClick={e => { e.stopPropagation(); viewFhir(id) }}
      className="text-xs font-normal text-nhs-blue hover:underline whitespace-nowrap"
    >
      View FHIR
    </button>
  )
}
