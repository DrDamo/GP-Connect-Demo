export interface ConceptTerms {
  available: boolean
  preferred: { descriptionId: string; term: string } | null
  terms: { descriptionId: string; term: string }[]
}

/** The term to start with: exactly what was typed, else what the picker showed,
 *  else the preferred term. */
export function chooseTerm(terms: ConceptTerms, typed: string, shown: string) {
  const find = (text: string) => terms.terms.find(t => t.term.toLowerCase() === text.trim().toLowerCase())
  return find(typed) ?? find(shown) ?? terms.preferred
}
