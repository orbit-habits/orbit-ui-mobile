// The two disposable demo accounts of the store images and the pure builders that the seed uses.
// Moved from the generator that lived outside the repository (build.cjs, getDemoAccounts).
import { createCipheriv, randomBytes } from "node:crypto"

export const addDays = (date, delta) => {
  const moment = new Date(`${date}T12:00:00Z`)
  moment.setUTCDate(moment.getUTCDate() + delta)
  return moment.toISOString().slice(0, 10)
}

export const sqlLit = (value) => (value === null || value === undefined ? "NULL" : `'${String(value).replaceAll("'", "''")}'`)

/** The column format of the API: `enc:` and base64 of nonce, ciphertext and tag of AES-256-GCM. */
export const encryptField = (key, plaintext, nonce = randomBytes(12)) => {
  const cipher = createCipheriv("aes-256-gcm", key, nonce)
  const body = Buffer.concat([cipher.update(Buffer.from(plaintext, "utf8")), cipher.final()])
  return `enc:${Buffer.concat([nonce, body, cipher.getAuthTag()]).toString("base64")}`
}

// A habit of the history set runs for 32 days; a recent one starts 2 days ago; a weekly one has a due offset.
const history = (title, description, emoji, dueTime, extra = {}) => ({ title, description, emoji, dueTime, historyHabit: true, ...extra })
const recent = (title, description, emoji, dueTime) => ({ title, description, emoji, dueTime, recentStartOffset: -2 })
const weekly = (title, description, emoji, dueTime, dueOffset) => ({ title, description, emoji, dueTime, frequencyUnit: "Week", dueOffset })
const list = (...items) => items.map(([text, isChecked]) => ({ text, isChecked }))

export const getDemoAccounts = () => [
  {
    locale: "en-US",
    apiLang: "en",
    email: "demo-en@useorbit.org",
    code: "111111",
    name: "Alex",
    allLabel: "All",
    createTitle: "Stretch for 10 min every morning",
    habits: [
      history("Morning reset", "Slow start before opening messages", "🌅", "08:00:00", { completedToday: true, checklistItems: list(["Drink a full glass of water", true], ["5-minute mobility stretch", true], ["No phone before coffee", false]) }),
      history("20-minute walk", "Step outside right after lunch", "🚶", "12:30:00"),
      history("Take vitamins", "Magnesium and D3 with breakfast", "💊", "09:00:00", { completedToday: true }),
      history("Focus block", "45 minutes on one priority task", "🎯", "10:00:00", { checklistItems: list(["Silence notifications", true], ["Pick the single next step", true], ["Write down where to resume", false]) }),
      history("Read 15 pages", "Book open on the nightstand", "📖", "21:00:00"),
      history("Three lines in journal", "Close out the day before sleep", "📓", "21:45:00"),
      recent("Refill water bottle", "Keep cold water on the desk", "💧", "11:15:00"),
      recent("Clear desk & inbox", "10-minute afternoon reset", "📥", "15:00:00"),
      recent("Stretch shoulders & neck", "Unwind after closing the laptop", "🧘", "17:45:00"),
      recent("Set out tomorrow's clothes", "One less decision in the morning", "👕", "20:15:00"),
      weekly("Change bedsheets", "Saturday morning reset", "🧺", "11:00:00", 4),
      weekly("Plan the week", "15 minutes with Sunday coffee", "🗓️", "10:00:00", 5),
    ],
    goals: [
      { title: "Read 30 nights", description: "15 pages every night", targetValue: 30, unit: "nights", deadlineDays: 19, habitIndices: [4] },
      { title: "25 midday walks", description: "Step outside after lunch", targetValue: 25, unit: "walks", deadlineDays: 12, habitIndices: [1] },
    ],
    proactive: { text: "Morning reset and vitamins are done. Ready for your focus block or midday walk?", actionLabel: "Log midday walk", actionPrompt: "I finished my 20-minute walk" },
    chat: {
      walkIndex: 1,
      readIndex: 4,
      journalIndex: 5,
      userPrompt: "Finished my 20-minute walk. Push reading and journaling 30 min later tonight.",
      assistantText: "Logged your walk, and here is the schedule change for tonight. Approve it whenever you are ready.",
      logDisplayName: "Log habit",
      logSummary: "Log 20-minute walk for today",
      moveDisplayName: "Change 2 habits",
      moveSummary: "Move Read 15 pages to 9:30 PM and Three lines in journal to 10:00 PM",
      followUps: ["How is my week going?", "Add a Friday review"],
    },
  },
  {
    locale: "pt-BR",
    apiLang: "pt-BR",
    email: "demo-pt@useorbit.org",
    code: "222222",
    name: "Lucas",
    allLabel: "Todos",
    createTitle: "Alongar 10 min toda manhã",
    habits: [
      history("Começo da manhã", "Sem pressa antes de abrir mensagens", "🌅", "08:00:00", { completedToday: true, checklistItems: list(["Beber um copo cheio d'água", true], ["Alongar por 5 minutos", true], ["Sem celular antes do café", false]) }),
      history("Caminhada de 20 min", "Sair um pouco depois do almoço", "🚶", "12:30:00"),
      history("Tomar vitaminas", "Magnésio e D3 junto com o café", "💊", "09:00:00", { completedToday: true }),
      history("Bloco de foco", "45 minutos em uma prioridade só", "🎯", "10:00:00", { checklistItems: list(["Silenciar notificações", true], ["Escolher o próximo passo", true], ["Anotar de onde retomar", false]) }),
      history("Ler 15 páginas", "Livro aberto na cabeceira", "📖", "21:00:00"),
      history("Três linhas no diário", "Fechar o dia com calma", "📓", "21:45:00"),
      recent("Encher garrafa d'água", "Deixar água por perto na mesa", "💧", "11:15:00"),
      recent("Organizar mesa e e-mails", "Pausa rápida de 10 min à tarde", "📥", "15:00:00"),
      recent("Alongar ombros e pescoço", "Soltar a tensão ao fechar o notebook", "🧘", "17:45:00"),
      recent("Separar roupa de amanhã", "Uma decisão a menos cedo", "👕", "20:15:00"),
      weekly("Trocar roupa de cama", "Sábado de manhã", "🧺", "11:00:00", 4),
      weekly("Planejar a semana", "15 minutos com café no domingo", "🗓️", "10:00:00", 5),
    ],
    goals: [
      { title: "Ler por 30 noites", description: "15 páginas toda noite", targetValue: 30, unit: "noites", deadlineDays: 19, habitIndices: [4] },
      { title: "25 caminhadas no mês", description: "Dar uma volta após o almoço", targetValue: 25, unit: "dias", deadlineDays: 12, habitIndices: [1] },
    ],
    proactive: { text: "Começo da manhã e vitaminas já foram. Vamos pro bloco de foco ou caminhada?", actionLabel: "Registrar caminhada", actionPrompt: "Fiz minha caminhada de 20 min" },
    chat: {
      walkIndex: 1,
      readIndex: 4,
      journalIndex: 5,
      userPrompt: "Fiz minha caminhada de 20 min. Passa a leitura e o diário 30 min para mais tarde hoje.",
      assistantText: "Registrei sua caminhada, e aqui está a prévia dos novos horários da noite. É só aprovar se estiver certo.",
      logDisplayName: "Registrar hábito",
      logSummary: "Registrar Caminhada de 20 min hoje",
      moveDisplayName: "Mudar 2 hábitos",
      moveSummary: "Passar Ler 15 páginas para 21:30 e Três linhas no diário para 22:00",
      followUps: ["Como está minha semana?", "Criar revisão de sexta"],
    },
  },
]

/** The first and last day a habit of the account covers, as the API call of its creation needs them. */
export const habitDates = (habit, today) => ({
  startDate: habit.dueOffset ? addDays(today, habit.dueOffset - 14) : habit.recentStartOffset ? addDays(today, habit.recentStartOffset) : addDays(today, -32),
  dueDate: habit.dueOffset ? addDays(today, habit.dueOffset) : today,
})

const change = (habit, field, oldValue, newValue, valueType, extra = {}) => ({
  entityId: habit.id,
  entityName: habit.title,
  entityEmoji: habit.emoji,
  field,
  oldValue,
  newValue,
  valueType,
  ...extra,
  provenance: "requested",
})

const item = (habit, stateFingerprint, changes) => ({ itemId: `item-${habit.id}`, entityId: habit.id, entityName: habit.title, entityEmoji: habit.emoji, habitType: "daily", stateFingerprint, fields: changes })

const pending = (id, capabilityId, actionKey, displayName, summary, expiresAtUtc, previewFingerprint, changes, items) => ({
  id,
  capabilityId,
  actionKey,
  displayName,
  summary,
  riskClass: "Low",
  confirmationRequirement: "FreshConfirmation",
  expiresAtUtc,
  changeTargetCount: changes.length,
  previewFingerprint,
  changes,
  items,
})

/**
 * The assistant turn of the conversation screen: one approved log and one pending move of two habits.
 * `habits` are the created habits with their ids, `ids` holds conversationId, op1Id and op2Id.
 */
export const buildChat = (account, habits, today, ids, expiresAtUtc) => {
  const { chat } = account
  const walk = habits[chat.walkIndex]
  const read = habits[chat.readIndex]
  const journal = habits[chat.journalIndex]
  const logChange = change(walk, "date", null, today, "date")
  const readChange = change(read, "due_time", "21:00", "21:30", "time", { isEditable: true })
  const journalChange = change(journal, "due_time", "21:45", "22:00", "time", { isEditable: true })
  const response = {
    aiMessage: chat.assistantText,
    parts: [{ type: "text", text: chat.assistantText }],
    actions: [],
    operations: [],
    pendingOperations: [
      pending(ids.op1Id, "habits.write", "logHabit", chat.logDisplayName, chat.logSummary, expiresAtUtc, "fp-log-1", [logChange], [item(walk, "sf-1", [logChange])]),
      pending(ids.op2Id, "habits.bulk.write", "updateHabits", chat.moveDisplayName, chat.moveSummary, expiresAtUtc, "fp-move-2", [readChange, journalChange], [item(read, "sf-2", [readChange]), item(journal, "sf-3", [journalChange])]),
    ],
    followUps: chat.followUps,
    conversationId: ids.conversationId,
  }
  const outcomes = [
    {
      PendingOperationId: ids.op1Id,
      Outcome: "approved",
      Arguments: {},
      Revision: 1,
      PreviewRevised: false,
      Execution: { operationId: ids.op1Id, sourceName: "habits.log", riskClass: "Low", confirmationRequirement: "FreshConfirmation", status: "Succeeded", summary: chat.logSummary, targetId: walk.id, targetName: walk.title, access: "write" },
    },
    { PendingOperationId: ids.op2Id, Outcome: "pending", Arguments: {}, Revision: 1 },
  ]
  return { response, outcomes }
}
