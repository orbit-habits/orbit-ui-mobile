import type { SceneObject } from '../contracts/kit'

const OBJECT_OF_EMOJI: Readonly<Record<string, SceneObject>> = {
  '⏰': 'clock', '⏱️': 'clock', '🕰️': 'clock',
  '💊': 'bottle',
  '💧': 'glass', '🥛': 'glass', '🥤': 'glass', '🚰': 'glass',
  '👟': 'shoe', '🏃': 'shoe', '🏃‍♀️': 'shoe', '🏃‍♂️': 'shoe',
  '📖': 'book', '📚': 'book', '📕': 'book', '📗': 'book', '📘': 'book', '📙': 'book',
  '🏠': 'house', '🏡': 'house', '🧹': 'house',
  '🪴': 'plant', '🌱': 'plant', '🌿': 'plant',
}

/** The drawing of the film that shows a habit, by the emoji of the habit. The other habits keep their emoji. */
export function sceneObjectOf(emoji: string | null | undefined): SceneObject | undefined {
  return emoji ? OBJECT_OF_EMOJI[emoji] : undefined
}

const OBJECT_OF_WORD: readonly (readonly [RegExp, SceneObject])[] = [
  [/\b(water|drink|hydrat)|\b(água|agua|beber|hidrat)/iu, 'glass'],
  [/\b(walk|run|jog|exercise|workout)|\b(caminh|corr[ei]|exerc|treino|treinar)/iu, 'shoe'],
  [/\b(read|book|study)|\b(ler|leitura|livro|estud)/iu, 'book'],
  [/\b(tidy|clean|organi[sz]e|chores)|\b(arrum|limp|organiz)/iu, 'house'],
  [/\b(plant|garden)|\b(planta|jardim|regar)/iu, 'plant'],
  [/\b(pill|vitamin|medicine|medication)|\b(remédio|remedio|vitamina|medicamento)/iu, 'bottle'],
]

/** The drawing of the film for a habit that has no emoji yet, read from the words that the person typed. */
export function sceneObjectOfPhrase(phrase: string): SceneObject | undefined {
  return OBJECT_OF_WORD.find(([pattern]) => pattern.test(phrase))?.[1]
}
