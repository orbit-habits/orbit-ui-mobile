export const Asset = {
  fromModule: () => ({ downloadAsync: () => Promise.resolve(), localUri: null, uri: 'file:///asset' }),
}
