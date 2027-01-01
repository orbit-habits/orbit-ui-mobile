// The people of the evaluation. Each account is invented. A date is a number of days from today, so the picture never gets old.
// daily(title, options, children) repeats, task(title, day, options) happens once. `rate` is the share of days that the person
// did it, for each weekday from Sunday to Saturday, in the last 28 days.
const node = (title, o = {}, children = []) => ({ title, ...o, children })
const daily = (title, o = {}, children = []) => node(title, { unit: 'Day', every: 1, ...o }, children)
// The app stores a day of the week as a daily habit with days. "3 times a week" is a flexible habit of the unit Week.
const weekly = (title, o = {}, children = []) => node(title, { unit: o.flexible ? 'Week' : 'Day', every: 1, ...o }, children)
const task = (title, due = 0, o = {}) => node(title, { due, ...o })
const WORK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const steady = [0.3, 0.9, 0.95, 0.9, 0.85, 0.8, 0.6], weak = [0.1, 0.5, 0.45, 0.4, 0.4, 0.3, 0.15]

/** A large account in Portuguese: a school job, a sewing studio that opens soon, a party, about 40 loose tasks, repeated names, no order. */
const rita = {
  name: 'Rita', language: 'pt-BR', plan: 'pro', clock24: true, weekStart: 1,
  tags: ['Ateliê', 'Trabalho', 'Saúde', 'Festa'],
  habits: [
    daily('Água', { emoji: '🚰', rate: steady }, [1, 2, 3, 4].map(() => daily('Água 500 ml', { emoji: '💧', rate: steady }))),
    daily('Cuidar do gato', { emoji: '🐈', rate: steady }, [daily('Ração da manhã', { time: '07:00', rate: steady }), daily('Limpar a areia', { rate: weak }), daily('Brincar 10 minutos', { rate: weak }), daily('Ração da noite', { time: '19:30', rate: steady })]),
    daily('Pausa da tarde', { rate: steady }, [daily('Alongar as costas', { emoji: '🧘', rate: steady, tags: ['Saúde'] }), daily('Remédios', { emoji: '💊', rate: steady, tags: ['Saúde'], checklist: ['Vitamina C', 'Ferro', 'Antialérgico'] }), weekly('Medir a pressão', { days: ['Monday'], rate: weak, tags: ['Saúde'] })]),
    daily('Trabalho', { emoji: '🏫', days: WORK, rate: steady, tags: ['Trabalho'] }, [daily('Responder e-mails da escola', { days: WORK, time: '09:00', rate: steady }), daily('Conferir a lista de chamada', { days: WORK, time: '14:00', rate: steady }), task('Entregar relatório do bimestre', -3), task('Ligar pro convênio', -1)]),
    daily('Antes de dormir', { emoji: '🌙', time: '22:30', rate: weak }, [daily('Lavar a louça', { emoji: '🍽️', rate: steady }), daily('Separar a roupa de amanhã', { rate: weak }), daily('Ler 10 páginas', { emoji: '📖', rate: weak })]),
    weekly('Natação', { emoji: '🏊', every: 4, flexible: true, rate: weak, tags: ['Saúde'] }),
    weekly('Tirar o lixo', { emoji: '🗑️', days: ['Tuesday', 'Friday'], time: '19:00', rate: steady }),
    daily('Salgadinho', { bad: true, emoji: '🥨', rate: [0.7, 0.2, 0.2, 0.3, 0.2, 0.5, 0.8] }),
    node('Ideias de viagem', { general: true, checklist: ['Chapada Diamantina', 'Uruguai de carro', 'Lençóis Maranhenses'] }),
    task('Ceia de fim de ano', 0, { checklist: ['Definir o cardápio', 'Ver quem leva a sobremesa', 'Confirmar o horário', 'Separar a louça grande'] }),
    task('Levar o gato no veterinário', 1, { time: '09:30', description: 'Clínica na Mooca, leva 1 hora', emoji: '🐾' }),
    task('Consulta no dentista', 1, { time: '09:30', description: 'Dra. Paula, em Santana', emoji: '🦷' }),
    task('Pagar a conta de luz', 0, { emoji: '💡', description: 'Vence hoje' }),
    task('Pagar a taxa do alvará do ateliê', 6, { tags: ['Ateliê'] }),
    ...['Comprar agulha da overloque', 'Montar o provador', 'Consertar a luminária da bancada', 'Comprar manequim', 'Organizar os retalhos por cor', 'Encomendar a placa da fachada', 'Registrar o ateliê como MEI', 'Trocar o vidro da vitrine', 'Config da maquininha', 'Senha da maquininha', 'Comprar linha branca', 'Medir a bancada de corte', 'Contratar internet do ateliê', 'Levar as máquinas pro ateliê', 'Instalar as araras', 'Goteira no estoque do ateliê'].map((t, i) => task(t, i % 5 ? 0 : -4, i % 3 ? {} : { tags: ['Ateliê'] })),
    ...['Encomendar o bolo da festa', 'Encomendar os salgados da festa', 'Comprar balões', 'Convites da festa', 'Alugar mesas pra festa', 'Lista de convidados'].map((t, i) => task(t, i < 3 ? 0 : 2, i % 2 ? {} : { tags: ['Festa'] })),
    ...['Devolver a furadeira', 'Trocar o filtro do ar', 'Doar roupas de inverno', 'Comprar presente da madrinha', 'Comprar presente do amigo secreto', 'Cancelar o plano de TV', 'Renovar a CNH', 'Mandar o comprovante pra escola', 'Marcar oftalmologista', 'Fazer backup do celular', 'Responder a Camila'].map((t, i) => task(t, i % 4 ? 0 : -7)),
    task('Comprar pilha', -2, { done: true }), task('Lavar o carro', 0, { done: true, emoji: '🚗' }), task('Comprar agulha da overloque', -20, { done: true }),
  ],
  goals: [{ title: 'Ler 12 livros', target: 12, current: 9, unit: 'livros', deadline: 9 }, { title: 'Guardar para a máquina nova', target: 8000, current: 2600, unit: 'reais', deadline: 190 }, { title: 'Nadar 50 km', target: 50, current: 10, unit: 'km', deadline: 70 }],
}

/** A medium account in English: a runner who studies. Flexible habits, a bad habit, goals at risk. */
const maya = {
  name: 'Maya', language: 'en', plan: 'pro', clock24: false, weekStart: 0,
  tags: ['Health', 'School', 'Home'],
  habits: [
    weekly('Run', { emoji: '🏃', every: 3, flexible: true, rate: [0.8, 0.1, 0.6, 0.1, 0.5, 0.1, 0.4], tags: ['Health'] }),
    daily('Stretch', { emoji: '🧘', time: '07:15', rate: weak, tags: ['Health'] }),
    daily('Meditate', { emoji: '🧠', time: '07:00', rate: [0.9, 0.4, 0.4, 0.3, 0.4, 0.4, 0.8] }),
    daily('Morning routine', { rate: steady }, [daily('Make the bed', { rate: steady }), daily('Drink a glass of water', { rate: steady }), daily('Take vitamins', { rate: weak })]),
    daily('Study', { emoji: '📚', days: WORK, time: '18:00', rate: steady, tags: ['School'] }, [daily('Flashcards', { days: WORK, rate: steady }), daily('Problem set', { days: WORK, rate: weak })]),
    daily('Practice piano', { emoji: '🎹', time: '20:30', rate: weak }),
    weekly('Call mom', { emoji: '📞', days: ['Sunday'], rate: steady }), weekly('Call dad', { days: ['Wednesday'], rate: weak }),
    weekly('Clean the kitchen', { days: ['Saturday'], rate: steady, tags: ['Home'] }),
    daily('Smoking', { bad: true, emoji: '🚬', rate: [0.5, 0.1, 0.1, 0.2, 0.1, 0.4, 0.6] }),
    daily('Doomscrolling in bed', { bad: true, rate: [0.8, 0.6, 0.6, 0.7, 0.7, 0.8, 0.9] }),
    task('Chemistry exam', 12, { time: '08:00', emoji: '🧪', tags: ['School'] }), task('History essay', 6, { tags: ['School'] }), task('Register for spring classes', 3, { tags: ['School'] }),
    task('Buy running shoes', 0, { tags: ['Health'] }), task('Dentist appointment', 4, { time: '14:00' }), task('Return library books', -5), task('Fix bike tire', -2), task('Book flight home', 1),
    task('Pack for the trip', 8, { checklist: ['Passport', 'Charger', 'Running shoes', 'Gifts'] }), task('Water the plants', 0, { done: true, tags: ['Home'] }),
  ],
  goals: [{ title: 'Run a half marathon', target: 21, current: 8, unit: 'km', deadline: 82 }, { title: 'Read 20 books', target: 20, current: 4, unit: 'books', deadline: 9 }, { title: 'Save for a new laptop', target: 1500, current: 900, unit: 'dollars', deadline: 100 }],
}

/** A person on the first day: nothing in the account. */
const lia = { name: 'Lia', language: 'pt-BR', plan: 'free', clock24: true, weekStart: 1, tags: [], habits: [], goals: [] }

/** A small free account in English. */
const sam = {
  name: 'Sam', language: 'en', plan: 'free', clock24: false, weekStart: 1, tags: [],
  habits: [daily('Walk the dog', { emoji: '🐕', time: '07:30', rate: steady }), daily('Read', { emoji: '📖', rate: weak }), weekly('Laundry', { days: ['Sunday'], rate: steady }), task('Renew passport', 10), task('Fix the lamp', -1)],
  goals: [],
}

/** Many loose one-time tasks across money, a new house and videos, with times, reminders, notes, a checklist, an overdue date and wordy titles. */
const caio = {
  name: 'Caio', language: 'pt-BR', plan: 'pro', clock24: true, weekStart: 1, tags: [],
  habits: [
    daily('Treino', { emoji: '🏋️', time: '07:00', rate: steady }),
    daily('Ler 15 páginas', { emoji: '📖', time: '22:00', rate: weak }),
    task('Pagar o boleto do condomínio de R$ 840 antes das cinco da tarde', 0, { description: 'Débito na conta principal' }),
    task('Ligar pro gerente Marcos do Itaú pra pedir aumento do limite do cartão', 0, { time: '14:30', description: 'Agência Paulista' }),
    task('Transferir R$ 1.200 do aluguel pro proprietário', 0),
    task('Baixar extrato do Nubank', 0),
    task('Guardar comprovante do IPTU na pasta', -2),
    task('Visita técnica com o eletricista Roberto na casa nova pra ver o quadro', 0, { time: '16:00' }),
    task('Separar documentos da pasta da casa nova', 0, { checklist: ['Contrato assinado', 'Laudo da vistoria', 'Chaves reserva'] }),
    task('Comprar rolo, fita crepe e lona plástica pra pintura da casa nova', 0),
    task('Medir parede da sala da casa nova', 0),
    task('Fotografar relógio de luz da casa nova', 0),
    task('Testar torneiras do banheiro da casa nova', 0),
    task('Gravar vídeo sobre rotina da manhã mostrando o quadro novo', 0),
    task('Cortar erros do vídeo de ontem', 0),
    task('Exportar legenda do vídeo', 0),
    task('Subir capa do vídeo no canal', 0),
    task('Escrever descrição do vídeo com os links', 0, { description: 'Colocar link do livro e cupom' }),
    task('Almoço com a mãe', 1, { time: '12:30', emoji: '🍝' }),
    task('Pagar conta de internet', 0, { done: true, emoji: '🌐' }),
    task('Trocar lâmpada da varanda', -2, { done: true }),
  ],
  goals: [],
}

/** Loose tasks for today with exact duplicates, a note and a timed reminder. */
const nora = {
  name: 'Nora', language: 'en', plan: 'pro', clock24: false, weekStart: 0, tags: [],
  habits: [
    daily('Morning walk', { emoji: '🚶', time: '07:30', rate: steady }),
    task('Pay water bill', 0),
    task('Pay water bill', 0),
    task('Send tax forms to accountant', 0),
    task('Send tax forms to accountant', 0),
    task('Check Visa card statement', 0, { description: 'Look for duplicate hotel charge' }),
    task('Transfer $450 to savings', 0),
    task('Call locksmith for back door', 0, { time: '15:00' }),
    task('Buy spare house keys', 0),
    task('Oil front door hinges', 0),
    task('Buy coffee beans', 0, { done: true, emoji: '☕' }),
  ],
  goals: [],
}

/** Five clean, short tasks on unrelated subjects, each already with an icon. */
const vera = {
  name: 'Vera', language: 'en', plan: 'pro', clock24: false, weekStart: 1, tags: [],
  habits: [
    daily('Stretch', { emoji: '🧘', time: '08:00', rate: steady }),
    task('Dentist with Dr. Park', 0, { emoji: '🦷', time: '10:30', description: 'Bring X-ray' }),
    task('Pick up passport', 0, { emoji: '🛂', time: '15:00' }),
    task('Call grandma for her birthday', 0, { emoji: '🎂' }),
    task('Tune guitar', 0, { emoji: '🎸' }),
    task('Return Maria’s drill', 0, { emoji: '🪛' }),
  ],
  goals: [],
}

const overdueOrganize = {
  name: 'Ana', language: 'pt-BR', plan: 'pro', clock24: true, weekStart: 1, tags: [], goals: [],
  habits: [
    daily('Contas', { emoji: '💰' }, [task('Revisar orçamento', -3)]),
    task('Pagar conta de luz', -4, { time: '15:00', description: 'Usar a conta principal' }),
    task('Pagar conta de água', -2),
    task('Comprar tinta para a casa', -5, { checklist: ['Escolher cor', 'Medir parede'] }),
    task('Medir a sala da casa', -1),
    task('Ligar para o dentista', -6, { emoji: '🦷' }),
    task('Almoço amanhã', 1),
    node('Ideias de viagem', { general: true }),
    task('Comprar café', -1, { done: true }),
    daily('Caminhar', { rate: steady }),
  ],
}

const overdueOrganizeEn = { ...overdueOrganize, language: 'en' }

export const ACCOUNTS = { rita, maya, lia, sam, caio, nora, vera, overdueOrganize, overdueOrganizeEn }
