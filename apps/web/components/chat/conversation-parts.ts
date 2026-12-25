/** The heavy parts of the conversation and then the conversation itself. One file brings all of them, and each one runs its code only when it is called. https://webpack.js.org/api/module-methods/#webpackmode */
export const conversationParts = [
  () => import(/* webpackMode: "eager" */ '@/components/chat/message-bubble'),
  () => import(/* webpackMode: "eager" */ '@/components/goals/goal-page-overlay'),
  () => import(/* webpackMode: "eager" */ '@/components/chat/conversation'),
] as const
