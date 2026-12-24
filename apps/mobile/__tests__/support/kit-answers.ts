const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

type AnswerHost = { type: unknown; parent: AnswerHost | null; props: Record<string, unknown>; findAll: (predicate: (node: AnswerHost) => boolean) => AnswerHost[] }
type AnswerTree = { findAll: AnswerHost['findAll'] }

const ROLES = ['radio', 'checkbox']

/** The answers of the kit `Answers`: one press target for each word, in the order that a person sees them. */
export function findAnswers(root: AnswerTree): AnswerHost[] {
  const marked = root.findAll((node) => ROLES.includes(String(node.props.accessibilityRole)) && typeof node.props.onPress === 'function')
  return marked.filter((node) => !marked.includes(node.parent as AnswerHost))
}

/** The text that a person reads on an answer. */
export function answerLabel(answer: AnswerHost): string {
  return String(answer.props.accessibilityLabel)
}

/** Presses the answer with this label, or the one at this place, as a finger does. */
export async function pressAnswer(root: AnswerTree, which: string | number = 0): Promise<void> {
  const answers = findAnswers(root)
  const answer = typeof which === 'number' ? answers[which] : answers.find((node) => answerLabel(node) === which)
  if (!answer) throw new Error(`No answer ${String(which)} among: ${answers.map(answerLabel).join(', ')}`)
  await renderer.act(async () => {
    ;(answer.props.onPress as () => void)()
    await Promise.resolve()
  })
}
