# 16. CodeableConcept — GP Connect Implementation

**Source:** https://simplifier.net/guide/gpconnect-data-model/Home/Build/Codeable-Concept

---

## Overview

The `CodeableConcept` is the most important data type in GP Connect FHIR STU3. It carries clinical codes (SNOMED CT, READ2, CTV3, dm+d) along with the original text selected by the clinician.

NHS Digital extends the base CodeableConcept with `Extension-coding-sctdescid` to carry the SNOMED CT description ID — crucial because a description ID can carry different meaning to the concept ID (different wording).

---

## Structure

```xml
<code>
  <coding>
    <extension url="https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid">
      <extension url="descriptionId">
        <valueId value="" />          <!-- SNOMED description ID -->
      </extension>
      <extension url="descriptionDisplay">
        <valueString value="" />      <!-- term text for this description ID -->
      </extension>
    </extension>
    <system value="" />               <!-- terminology system URI -->
    <code value="" />                 <!-- concept/code ID -->
    <display value="" />              <!-- preferred term for concept -->
    <version value="" />              <!-- NOT used for SNOMED CT -->
    <userSelected value="" />         <!-- true if user selected this code -->
  </coding>
  <text value="" />                   <!-- original term text shown to user -->
</code>
```

---

## Field Population Rules

| Level | Field | Rule |
|---|---|---|
| coding (SNOMED CT) | system | `"http://snomed.info/sct"` |
| coding (SNOMED CT) | code | SNOMED CT concept ID |
| coding (SNOMED CT) | display | Current preferred term per NHS Realm Language Reference Sets |
| coding (SNOMED CT) | descriptionId | SNOMED description ID recorded. Only if available. |
| coding (SNOMED CT) | descriptionDisplay | Text of description ID — only if different from `display` |
| coding (SNOMED CT) | userSelected | TRUE if user selected this code; MUST NOT be populated if false — for consuming systems, absence of this element indicates FALSE |
| coding (other) | system | URI identifying the code system |
| coding (other) | code | The clinical code |
| coding (other) | display | Longest variant text for current preferred term |
| coding (other) | descriptionId | DO NOT populate (SNOMED only) |
| coding (other) | userSelected | TRUE if user selected; OMIT if false |
| text | | Original text selected/entered by user. Only if no user-selected translation set with display/descriptionDisplay. Populate when displayed text ≠ code term. |

---

## When to Populate Each Element

- Populate a SNOMED CT `coding` only if a SNOMED CT concept ID is stored for the item. A non-SNOMED `coding` is populated for each other code held, including one entry per translation.
- The sending system determines the current preferred term for `display`, because preferred terms change over time.
- Where the text shown to the user when they recorded the item is not identical to the code's term, that text must be carried: in `descriptionDisplay` on the user-selected coding where a description ID exists, otherwise in `text`.
- `coding.version` is not used for SNOMED CT.
- The guidance spells the extension name inconsistently (`Extension-coding-sctdescid`, `Extension-codingsctdescid`, `Extensioncoding-sctdescid`), and real suppliers use both the `fhir.hl7.org.uk` and `fhir.nhs.uk` hosts. A consumer should be tolerant of these.

---

## Sending dm+d Codes

dm+d codes from TRUD XML resources do not contain description IDs — do not populate `descriptionId`. Where available, include it.

```json
{
  "code": {
    "coding": [{
      "code": "323509004",
      "display": "Amoxicillin 250mg capsules",
      "system": "http://snomed.info/sct",
      "userSelected": "true"
    }]
  }
}
```

---

## Sending a SNOMED CT Concept with Preferred Term

`descriptionId`, `code` and `system` must be populated. `descriptionDisplay` is not needed, because it would repeat `display`.

```json
{
  "code": {
    "coding": [{
      "extension": [{
        "url": "https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid",
        "extension": [{"url": "descriptionId", "valueId": "37436014"}]
      }],
      "code": "22298006",
      "display": "Myocardial infarction",
      "system": "http://snomed.info/sct",
      "userSelected": "true"
    }]
  }
}
```

---

## Sending a Non-Preferred Term (descriptionDisplay required)

When the description ID maps to a synonym rather than the preferred term, populate `descriptionDisplay`:

```json
{
  "code": {
    "coding": [{
      "extension": [{
        "url": "https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid",
        "extension": [
          {"url": "descriptionId", "valueId": "37443015"},
          {"url": "descriptionDisplay", "valueString": "Heart attack"}
        ]
      }],
      "code": "22298006",
      "display": "Myocardial infarction",
      "system": "http://snomed.info/sct",
      "userSelected": "true"
    }]
  }
}
```

---

## Concept with an Unknown Coding System and Code

In the exceptional case that the code is unknown, send `text` with no `coding`:

```json
{ "code": { "text": "Myocardial infarction" } }
```

---

## Description IDs from Outside the UK Edition

The `descriptionId`/`descriptionDisplay` extension is also used to carry local/national extension terms alongside the international SNOMED CT concept and preferred term.

**Description not in the UK Edition, concept in the UK Edition** (e.g. an EMIS local namespace description, including one declared locally as preferred): the concept `code` and its `display` are SNOMED content, while `descriptionId` and `descriptionDisplay` carry the local description:

```json
{
  "code": {
    "coding": [{
      "extension": [{
        "url": "https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid",
        "extension": [
          {"url": "descriptionId", "valueId": "787121000006116"},
          {"url": "descriptionDisplay", "valueString": "Ideal weight"}
        ]
      }],
      "code": "170804003",
      "display": "Ideal body weight",
      "system": "http://snomed.info/sct",
      "userSelected": "true"
    }]
  }
}
```

**Neither concept nor description in the UK Edition** (e.g. a Canadian extension): the same pattern applies. `text` carries what the user saw, here the wording from a data entry template, and so takes precedence for display:

```json
{
  "code": {
    "coding": [{
      "extension": [{
        "url": "https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid",
        "extension": [
          {"url": "descriptionId", "valueId": "253790221000087110"},
          {"url": "descriptionDisplay", "valueString": "Use of illicit drugs unknown"}
        ]
      }],
      "code": "186782131000087106",
      "display": "Use of illicit type drug unknown",
      "system": "http://snomed.info/sct",
      "userSelected": "true"
    }],
    "text": "Not known whether uses illicit drugs"
  }
}
```

*(Source: Home/Build/Codeable-Concept, description ID extension scenarios)*

---

## Sending a Translation Set (Legacy Code + SNOMED Mapping)

Where a code was originally entered as READ2 or CTV3 and mapped to SNOMED, include multiple `coding` elements — one per system. `userSelected` marks the coding the user actually selected; the mapped/derived coding(s) omit `userSelected` (i.e. they are system-derived, not user-selected):

```json
{
  "code": {
    "coding": [
      {
        "code": "44I4.00",
        "display": "Serum potassium",
        "system": "http://read.info/readv2",
        "userSelected": "true"
      },
      {
        "extension": [{"url": "https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid",
          "extension": [{"url": "descriptionId", "valueId": "2573011000000117"}]
        }],
        "system": "http://snomed.info/sct",
        "code": "1000651000000109",
        "display": "Serum potassium level"
      }
    ],
    "text": "Serum potassium"
  }
}
```

---

Most legacy mappings pair a concept ID with one of its description IDs, which may not be the preferred term. Where the mapping is to a concept ID only, the originally entered legacy description is the clinically relevant text.

A set with two translations, where the user selected a Read v2 term code and saw the wording "Moles":

```json
{
  "code": {
    "coding": [
      { "system": "http://read.info/readv2", "code": "B76..14", "display": "Mole of skin", "userSelected": "true" },
      { "system": "http://read.info/ctv3", "code": "X78Uv", "display": "Benign melanocytic naevus of skin" },
      {
        "extension": [{"url": "https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid",
          "extension": [
            {"url": "descriptionId", "valueId": "1787065011"},
            {"url": "descriptionDisplay", "valueString": "Mole of skin"}
          ]
        }],
        "system": "http://snomed.info/sct",
        "code": "400010006",
        "display": "Melanocytic naevus of skin"
      }
    ],
    "text": "Moles"
  }
}
```

---

## Read Code Rules

- All Read Codes represented as full 5 characters
- 4-byte codes preceded by a full-stop: `.6521`
- Trailing full-stops are significant and must be included: `H43..` (not `H43`)
- Upper/lower case is significant — Read Codes are case-sensitive
- Read Code Version 2 term codes: 7-character string = Read Code (5) + Term Code (2), e.g. `7001200`
- NHS Clinical Terms V3 TermID: NOT used in GP Connect ("There are no plans to use the TermID in NHS Clinical Terms Version 3 and thus inclusion of TermId is not permitted")

---

## Storing and Propagating Clinical Codes

- A receiver may store any or all codes sent with an item. If it supports SNOMED CT it **must** store the SNOMED CT codes.
- If it understands none of the coding systems supplied, or none were supplied, it **may** record the item under a degrade code.
- When sending an item onward, a receiver may choose which codes to include, subject to the rules on SNOMED CT codes and original term text below. It could store and propagate a SNOMED CT code it does not understand, and should consider what happens if the item is later edited.
- How codes are displayed is the receiving system's design decision, made safely for its users.

---

## Degradation

Degradation occurs when a receiving system cannot understand a clinical code. The receiving system associates the item with an appropriate SNOMED degrade code, preserving structure and semantics. Common causes are different terminologies, different releases of the same terminology, and SNOMED CT extension content the receiver does not hold.

Degrade codes let degraded items still behave as their type: a degraded allergy appears with other allergies and can trigger prescribing decision support, and a degraded medication appears with other medications. The user's original wording travels in `text`.

| Degrade type | SNOMED code | Display |
|---|---|---|
| Degraded Drug Allergy | `196461000000101` | Transfer-degraded drug allergy |
| Degraded Non-Drug Allergy | `196471000000108` | Transfer-degraded non-drug allergy |
| Degraded Medication | `196421000000109` | Transfer-degraded medication entry |
| Degraded Plan | `196451000000104` | Transfer-degraded plan |
| Degraded Referral | `196431000000106` | Transfer-degraded referral |
| Degraded Request | `196441000000102` | Transfer-degraded request |
| Other degrade | `196411000000103` | Transfer-degraded record entry |

The appropriate context-specific degrade code must be used (e.g. an allergy degrade within an AllergyIntolerance resource). Where context is unclear, use `196411000000103` (Transfer-degraded record entry). Systems MUST NOT infer a type without clear indication.

**Example (degraded drug allergy):**
```json
{
  "code": {
    "coding": [{"display": "Transfer-degraded drug allergy", "code": "196461000000101", "system": "http://snomed.info/sct"}],
    "text": "Amoxicillin 250mg capsules"
  }
}
```

---

## Original Term Text Rules

The original term text is the text the clinician or user chose or typed.

### Strict order for deriving it (use the first that is present)

1. `text`
2. `coding.descriptionDisplay` where `userSelected = TRUE` (or `userSelected` is unpopulated and there is only one coding)
3. `coding.display` where `userSelected = TRUE` (or `userSelected` is unpopulated and there is only one coding)

`userSelected` need not sit next to the term in the payload, and it is often not populated at all.

### In practice

- `text` beats everything. It is used where the wording cannot be represented by a concept ID or description ID.
- If there is a mapped SNOMED CT coding, legacy codings (Read v2, CTV3) and local codings (e.g. EGTON) can be ignored for display, even if one of them is flagged `userSelected`.
- Where the SNOMED CT coding has a `descriptionDisplay` (sent alongside the `descriptionId`), that is the chosen synonym.
- Otherwise `display`, the preferred term, is shown. A `descriptionId` is often present too, with no `descriptionDisplay`.

**Storage:** Receiving systems MUST always store the original term text. It need not be stored separately if it can be derived from the code and the derived text is identical.  
**Display:** Receiving systems MUST always display the original term text to users.  
**Propagation:** Receiving systems MUST always include the original term text when forwarding data.  
**SNOMED storage:** A system that supports SNOMED CT MUST store any SNOMED CT code with `userSelected = TRUE`, including one from a release or extension it does not hold, and MUST propagate it in future exports.

### How this app applies the rules

- Every clinical view follows the "In practice" points: `text`, then the SNOMED CT coding's description display, then its display. Legacy and local codings are used only where there is no SNOMED CT term. `userSelected` decides between codings of the same kind.
- **Transfer degrade:** `text` holds only the original term. The original code and term are added to the resource's comment or notes, e.g. `Transfer-degraded from SNOMED CT 123456789: Original term`. A `Medication` has no notes, so the line goes on the statements and requests that use it. Where there is nowhere to record it, the code is left unchanged.
- **Create a Record** writes a picked code as a `userSelected` coding with no `text`, and an uncoded entry as `text` with no `coding`. The picked code's term can be chosen: `display` is the preferred term, the coding carries the `descriptionId` of the chosen term, and `descriptionDisplay` is added when that term isn't the preferred one. Where no description data is available, the extension is omitted.

---

## Sources

- https://simplifier.net/guide/gpconnect-data-model/Home/Build/Codeable-Concept
- https://simplifier.net/guide/gpconnect-data-model/Home/Design/Clinical-terminologies?version=current
