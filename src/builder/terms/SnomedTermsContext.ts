import { createContext } from 'react'
import type { SnomedTermRef } from '../types'

/** Records the description behind a picked term in the draft. */
export const SnomedTermsContext = createContext<(code: string, term: string, ref: SnomedTermRef) => void>(() => {})
