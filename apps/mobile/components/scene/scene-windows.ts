type Cover = (covered: boolean) => void

const windows: Cover[] = []

function tell() {
  for (const [place, cover] of windows.entries()) cover(place < windows.length - 1)
}

/** Each native window of the app has its own Orbit. Only the window in front plays, so one Orbit is on the screen at a time. */
export function openSceneWindow(cover: Cover) {
  windows.push(cover)
  tell()
  return () => {
    windows.splice(windows.indexOf(cover), 1)
    tell()
  }
}
