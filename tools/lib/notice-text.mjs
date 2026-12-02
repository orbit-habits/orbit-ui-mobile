/**
 * The words of a notice or a question to the owner. He reads Ecliptic in Brazilian Portuguese. The driver frame of each notice is
 * Portuguese, but a ticket title, a worker reason and an error are English. So one short `claude -p` call rewrites the whole
 * notice, and one writes the title and the 3 lines of a question. When a call fails, the text goes out as the driver wrote it.
 */

export const NOTICE_MODEL = "claude-sonnet-5-5"
export const REWRITE_TIMEOUT_MS = 60 * 1000

export const REWRITE_PROMPT = [
  "Reescreva o aviso do driver do Orbit que vem na entrada como um aviso em português do Brasil, para o dono do Orbit. Ele tem TDAH.",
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

export const QUESTION_PROMPT = [
  "Escreva a decisão que o driver do Orbit pede ao dono do Orbit, em português do Brasil. Ele tem TDAH e não é técnico. A entrada diz o tipo: pergunta ou passo.",
  "Responda com exatamente 4 linhas, nesta ordem:",
  "Primeira linha: o título, só o título, sem rótulo, no máximo 8 palavras.",
  "🎯 o que é, no máximo 12 palavras.",
  "💡 o que você recomenda, no máximo 12 palavras. Sem recomendação na entrada, diga a opção mais segura. Para um passo, diga o que ele faz.",
  "⚠️ o que muda se ele disser sim, no máximo 12 palavras. Para um passo, diga o que muda quando ele tocar em Feito.",
  "Regras:",
  "- Palavras do dia a dia. Uma ideia por linha.",
  "- Texto puro: nunca asterisco, sublinhado, crase, # ou tabela.",
  "- Nunca cite número de pull request, ticket, branch, commit, caminho de arquivo, comando ou link.",
  "- Nomes de produto e de conta ficam como são (Orbit).",
  "- Não invente nada que a entrada não diz.",
  "Responda só com as 4 linhas.",
].join("\n")

const printArguments = (prompt) => [
  "-p", "--model", NOTICE_MODEL, "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
  "--output-format", "text", "--system-prompt", prompt,
]

/** The arguments of the rewrite call: no tool, no MCP server, no setting file, no saved session, and plain text out. */
export const rewriteArguments = () => printArguments(REWRITE_PROMPT)

/** The same call with the prompt of a question. */
export const questionArguments = () => printArguments(QUESTION_PROMPT)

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
