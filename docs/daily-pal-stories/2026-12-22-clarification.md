# Daily Pal Stories: owner clarification, 22 December 2026

The original `brief.md` remains intact as historical reference. This clarification
supersedes its compulsory single-detail and advance fact-approval restrictions.

Pals may proactively research online, combine relevant business context and multiple
supporting details, find reuse-cleared assets, and develop one coherent audience-facing
story. The owner does not have to establish a fact inventory or approve every line in
advance. Creative interpretation is welcome; invented business proof is not.

Evidence and asset permission are separate. Finding a photo online does not authorize
its reuse. Unsupported or disputed material must be omitted or held, not silently
described as fact. An unusable optional asset should not stop an illustrated story.

The first renderer remains useful for illustration and rhythmic type. Photography,
footage and recorded sound can be supplied through versioned adapters; they are not
yet drawn/mixed by the first renderer. No synthetic presenters or reference-film reuse.

## Implementation boundary for this change

`story-context.ts` accepts multiple claims, source excerpts, dates, line mappings and
media permission records. A trusted server adapter can compile this context into all
eight existing direction profiles. It does not make live research or AI calls.

The offline gate conservatively requires excerpt support and explicit factual-line
mapping. It is not a semantic fact checker. Creative lines pass only a conservative
question/invitation grammar in this version. Real source extraction, semantic checking
and creative drafting remain inactive until a live adapter and spending controls are
approved. Do not call this autonomous online research today.

The server understands version-2 contexts stored in the existing JSON body, keeping
the database's legacy `approved` status as a release gate. No contexts or customer rows
are inserted by this change. No new client write path can manufacture verification.
The future trusted ingestion adapter must set that release status only after evidence
checks, without requiring an owner to press Approve. Existing owner-approved facts and
their editor remain unchanged. Legacy SQL gates are preserved.