/**
 * The words of a notice to the owner's phone. The owner reads Telegram in Brazilian Portuguese, in the style of
 * `scripts/automations/telegram-style.md` of the brain repository. The driver frame of each notice is Portuguese, but a ticket
 * title, a worker reason and an error are English. So one short `claude -p` call rewrites the whole notice. When the call fails,
 * the notice goes out as the driver wrote it.
 */

export const NOTICE_MODEL = "claude-sonnet-5-5"
export const REWRITE_TIMEOUT_MS = 60 * 1000

export const REWRITE_PROMPT = [
  "Reescreva o aviso do driver do Orbit que vem na entrada como uma mensagem de Telegram em português do Brasil, para o dono do Orbit. Ele tem TDAH.",
  "Regras:",
  "- Comece pelo que importa: o que aconteceu, ou o que ele faz agora.",
  "- No máximo 6 linhas curtas. Uma ideia por frase, com palavras do dia a dia.",
  "- Comece cada bloco com um emoji: ⚠️ precisa de você, ✅ feito, 🚀 entregue, ⏸️ pausa.",
  "- Texto puro: nunca asterisco, sublinhado, crase, # ou tabela.",
  "- Sem jargão de código. Não cite número de pull request, ticket, branch ou commit.",
  "- Nomes de produto, ferramenta, conta e comando ficam como são (Orbit, Terraform, Cloudflare, claude auth login, /over-limit).",
  "- Mostre cada horário em BRT primeiro, com UTC entre parênteses.",
  "- Copie cada link exatamente, na última linha.",
  "- Não invente nada que a entrada não diz.",
  "Responda só com a mensagem.",
].join("\n")

/** The arguments of the rewrite call: no tool, no MCP server, no setting file, no saved session, and plain text out. */
export const rewriteArguments = () => [
  "-p", "--model", NOTICE_MODEL, "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
  "--output-format", "text", "--system-prompt", REWRITE_PROMPT,
]

const LINK = /https?:\/\/\S+/g

/**
 * The Portuguese text of a notice, or null. `rewrite` takes the text and gives the answer of the model, or null. Null comes from
 * a missing `rewrite`, a failed or empty answer. A link of the source that the answer drops goes back on its own line.
 */
export const toPortuguese = async (text, { rewrite } = {}) => {
  if (typeof rewrite !== "function") return null
  let answer
  try {
    answer = await rewrite(text)
  } catch {
    return null
  }
  if (typeof answer !== "string" || answer.trim() === "") return null
  const written = answer.trim()
  const dropped = [...new Set(text.match(LINK) ?? [])].filter((link) => !written.includes(link))
  return [written, ...dropped].join("\n")
}
