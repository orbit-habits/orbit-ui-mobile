/** An access token of `user-1` that expires in the given number of seconds. */
export function sessionToken(secondsLeft: number): string {
  const claims = {
    exp: Math.floor(Date.now() / 1000) + secondsLeft,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': 'user-1',
  }
  return `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`
}
