import { act } from 'react-test-renderer'
import { renderedText } from './react-test-renderer'

type MenuHost = { type: unknown; props: Record<string, unknown>; children?: unknown[] }
type MenuTree = { root: { findAll: (predicate: (node: MenuHost) => boolean) => MenuHost[] } }

/** The two ways to make a key are buttons at the foot of the key page: press the one that is named. */
export async function chooseApiKeyCreation(tree: MenuTree, label: string) {
  const way = tree.root.findAll((node) => typeof node.type === 'string' && ['button', 'radio', 'checkbox'].includes(node.props.accessibilityRole as string) && typeof node.props.onPress === 'function' && (node.props.accessibilityLabel === label || renderedText(node) === label))[0]!
  await act(() => { (way.props.onPress as () => void)() })
}

type FieldTree = { root: { findAll: (predicate: (node: MenuHost) => boolean) => MenuHost[] } }

export function revealApiKeyExpiry(tree: FieldTree, question = 'profile.apiKeys.setExpiry', label = 'orbitMcp.expiresAtLabel') {
  if (tree.root.findAll((node) => node.props.label === label).length > 0) return
  const row = tree.root.findAll((node) => node.props.title === question && typeof node.props.onClick === 'function')[0]!
  void act(() => { (row.props.onClick as () => void)() })
}
