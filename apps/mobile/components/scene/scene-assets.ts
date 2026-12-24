/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment -- Metro finds an asset only through a static require */
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'

const FILES: Record<string, number> = {
  shoe: require('../../../../packages/scene/src/things/plain/shoe.bin'),
  clock: require('../../../../packages/scene/src/things/plain/clock.bin'),
  bottle: require('../../../../packages/scene/src/things/plain/bottle.bin'),
  book: require('../../../../packages/scene/src/things/plain/book.bin'),
  glass: require('../../../../packages/scene/src/things/plain/glass.bin'),
  plant: require('../../../../packages/scene/src/things/plain/plant.bin'),
}

/** The bytes of a drawing of a habit, ready for the graphics chip. */
export async function readHabitFile(name: string) {
  const asset = Asset.fromModule(FILES[name]!)
  await asset.downloadAsync()
  return new File(asset.localUri ?? asset.uri).bytes()
}
