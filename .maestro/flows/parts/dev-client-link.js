// The link that opens the development build on the Metro server of this slot. API is http://localhost:<5100 + slot> and Metro is 8200 + slot, as in `factory/app.mjs`.
output.link = `exp+orbit://expo-development-client/?url=${encodeURIComponent(`http://localhost:${Number(API.split(':').pop()) + 3100}`)}&disableOnboarding=1`
