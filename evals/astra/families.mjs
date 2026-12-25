// The request families that orbit-api serves with code of their own, and the old code path of each one. A corpus case that
// covers a family names that path in `metadata.legacyPaths`, so the step that deletes the old path finds the code of a
// family from its cases. A path is `file: symbol, symbol`; a file of ProcessUserChatCommand is named by its suffix.
const handler = (suffix) => `src/Orbit.Application/Chat/Commands/ProcessUserChatCommand.${suffix}.cs`
const path = (file, ...symbols) => `${file}: ${symbols.join(', ')}`

const byFamily = (...patterns) => ({ metadata: { family } }) => patterns.some((pattern) => pattern instanceof RegExp ? pattern.test(family) : pattern === family)
const byId = (...ids) => ({ metadata: { id } }) => ids.includes(id)
const any = (...matchers) => (entry) => matchers.some((matches) => matches(entry))

export const families = [
  { name: 'Brain dump', covers: byFamily(/^brain-dump-/u), paths: [
    path('src/Orbit.Application/Chat/HabitModelInstructions.cs', 'BrainDump', 'BrainDumpCompletion'),
    path(handler('CreationReads'), 'AwaitCreationReads', 'CompleteCreationProposal', 'HasCombinedCreationPreview')] },
  { name: 'Restart', covers: byFamily(/^restart-/u), paths: [path(handler('Restart'), 'RejectInvalidRestartPlansAsync', 'ValidateRestartPlanAsync')] },
  { name: 'One small step', covers: byFamily(/^one-small-step/u, 'coaching-advice'),
    paths: [path(handler('OneSmallStep'), 'AddStartingStepContext', 'CanCompleteStartingStepRound')] },
  { name: 'Habit month', covers: byFamily('habit-month'), paths: [path(handler('HabitMonth'), 'ComposeHabitMonth')] },
  { name: 'Ranking', covers: byFamily('rankings'),
    paths: [path(handler('HabitRanking'), 'BuildRequestedHabitRanking', 'EnsureHabitRankingResult', 'CompleteRankingWithoutNarrative')] },
  { name: 'Suggestions', covers: byFamily(/^suggestions/u), paths: [
    path(handler('HabitSuggestions'), 'ComposeRegularReplyAsync', 'SuggestionAnswer'),
    path(handler('SuggestionBinding'), 'ResolveSuggestedHabitCall', 'BindIssuedSuggestions')] },
  { name: 'Offers', covers: byFamily(/^offers-/u),
    paths: [path(handler('Offers'), 'PrepareSelectedOfferAsync', 'LoadOfferDismissalsAsync', 'RecordModelOfferDismissalsAsync')] },
  { name: 'Offers in a preview', covers: byFamily(/^offers-/u), preview: true,
    paths: [path(handler('PreviewOffers'), 'ComposePreviewOfferAsync', 'PreviewOffers')] },
  { name: 'Placement', covers: byFamily('placement'), paths: [path(handler('Placement'), 'TryHandlePlacementTurnAsync')] },
  { name: 'Pending parents', covers: byFamily('existing-parents', 'offers-parent'),
    paths: [path(handler('PendingParents'), 'TryHandlePendingParentTurnAsync', 'ParentRevision')] },
  { name: 'Explicit headings', covers: byFamily('existing-parents'),
    paths: [path(handler('ExplicitHeadings'), 'RecoverExplicitHeadingsAsync', 'ExplicitHeadingItems')] },
  { name: 'Habit proposals', covers: any(byFamily('medical-batch', 'avoid-form'), byId('single-create-pt', 'legacy-create-pt')),
    paths: [path(handler('HabitProposals'), 'PrepareHabitProposals', 'CoalesceCreateCalls', 'CreationItems')] },
  { name: 'Revision of a held preview', covers: byFamily('medical-correction'), paths: [path(handler('RevisionCompletion'), 'CanCompleteRevisionRound')] },
  { name: 'Recovery of a create preview', covers: byFamily('preview-recovery'),
    paths: [path(handler('PreviewRecovery'), 'TryRecoverFreshCreateAsync', 'CanRecoverFreshCreate')] },
  { name: 'Day summary', covers: byFamily('hoje-next-step'), paths: [path(handler('DaySummary'), 'WithDaySummaryIntro', 'RequestedDaySummaryNarrative')] },
  { name: 'Feature help', covers: byFamily('feature-help', 'plan'), paths: [path(handler('HelpText'), 'ComposeFeatureHelpText', 'WrapHelpSentence')] },
  { name: 'Empty read', covers: any(byFamily('empty'), byId('grounding-missing-pt')),
    paths: [path(handler('EmptyRead'), 'RecoverEmptyReadReplyAsync', 'RecoverReadAnswerAsync')] },
  { name: 'No changes', covers: byFamily('no-changes'), paths: [path(handler('NoChanges'), 'ComposeFinalReplyAsync', 'BulkNoChangesMessage')] },
  { name: 'Capacity', covers: any(byFamily('capacity'), byId('edge-free-limit-en')), paths: [path(handler('Capacity'), 'CapacityRefusalAnswer', 'CapacityRefusalText')] },
  { name: 'Record selection', covers: byFamily(/^same-title-/u, 'ambiguity', 'choice', 'pickList'), paths: [
    path(handler('Selection'), 'ResolveNamedSelection'), path(handler('SelectionAsk'), 'TryIssueSelectionPickListAsync'),
    path(handler('SelectionCard'), 'SelectionCardVerdict')] },
  { name: 'Answered selection', covers: ({ metadata, vars }) => /^same-title-/u.test(metadata.family) && vars.outcome?.questions != null,
    paths: [path(handler('AnsweredSelection'), 'SeedAnsweredChoice', 'RepeatedDecisionError')] },
  { name: 'Denied writes', covers: byFamily('denied-writes'), paths: [path(handler('DeniedWrites'), 'DeniedWriteCorrection')] },
]

const covers = (family, entry) => family.covers(entry) && (!family.preview || entry.vars.outcome?.changes != null)

export const legacyPathsOf = (entry) => families.filter((family) => covers(family, entry)).flatMap(({ paths }) => paths)

// The problems of a corpus against the table: a family with no English case, no pt-BR case, or a case that does not name
// each old code path of the family that it covers.
export function familyProblems(entries) {
  return families.flatMap((family) => {
    const covering = entries.filter((entry) => covers(family, entry))
    return [
      ...['en', 'pt-BR'].filter((locale) => !covering.some(({ metadata }) => metadata.locale === locale))
        .map((locale) => `${family.name}: no ${locale} case`),
      ...covering.flatMap(({ metadata }) => family.paths.filter((entryPath) => !metadata.legacyPaths?.includes(entryPath))
        .map((entryPath) => `${metadata.id}: no old code path ${entryPath}`)),
    ]
  })
}
