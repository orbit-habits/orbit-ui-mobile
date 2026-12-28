let leftForGoogle = false

/** The Google sign-in of the import came back: the import then closes onto the Calendar, never onto the sign-in or its callback. */
export function markCalendarImportLeftForGoogle(): void {
  leftForGoogle = true
}

export function takeCalendarImportLeftForGoogle(): boolean {
  const left = leftForGoogle
  leftForGoogle = false
  return left
}
