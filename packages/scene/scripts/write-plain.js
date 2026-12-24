/** The lists of a plain file, one after the other. */
export function writePlain(shapes) {
  const text = JSON.stringify({ parts: shapes.map(({ part }) => part) });
  const head = new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4));
  const lists = shapes.flatMap(({ points, normals, index }) => [points, normals, index]);
  const pieces = [new Uint32Array([head.length]), head, ...lists];
  const bytes = new Uint8Array(pieces.reduce((sum, { byteLength }) => sum + Math.ceil(byteLength / 4) * 4, 0));
  let at = 0;
  for (const { buffer, byteOffset, byteLength } of pieces) {
    bytes.set(new Uint8Array(buffer, byteOffset, byteLength), at);
    at += Math.ceil(byteLength / 4) * 4;
  }
  return bytes;
}
