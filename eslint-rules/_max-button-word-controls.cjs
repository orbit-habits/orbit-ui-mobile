/** The controls that `max-button-words` reads in both apps. */
module.exports = [
  { name: "button", labelProps: ["children"] },
  { name: "PillButton", labelProps: ["children", "label"], iconOnly: true },
  { name: "Button", labelProps: ["children", "label"], iconOnly: true },
  { name: "Chip", labelProps: ["children"] },
  { name: "Pressable", labelProps: ["children"], roles: ["button", "tab", "menuitem"] },
  { name: "SegmentedControl", collectionProps: ["options"] },
  { name: "BottomTabBar", collectionProps: ["items"] },
  { name: "ListRow", labelProps: ["title", "action.label"], iconAction: true },
  // Ruling 7 of #2121: a quick option is an answer of at most 4 words, and the destination action of a result dialog takes 4.
  { name: "ResultDialog", labelProps: ["primaryLabel"], maxWords: 4 },
]
