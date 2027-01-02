# Orbit for Android, iPhone and iPad

Expo and Expo Router. The app calls `orbit-api` directly. The tokens are in SecureStore, and an SQLite queue holds the changes made offline.

What the code does not show:

- `android/` and `ios/` are output of Expo prebuild. A native fix goes in the app config or in a config plugin.
- `ORBIT_APP_VARIANT=staging` selects the staging app. The default is production.
- Each file in `patches/` names its upstream issue. Remove a patch only when an installed release holds the fix. `react-native-reanimated`: https://github.com/software-mansion/react-native-reanimated/pull/10895. `expo-modules-autolinking`: https://github.com/expo/expo/issues/54576.
- Only the access token enters the Keychain group of the iOS widget.
- Hermes has no `Intl.ListFormat` or other new `Intl` constructors, but Node has them, so a unit test passes and the phone throws. Polyfills load in `index.js`.
- An ICU text treats an apostrophe before `{`, `}` or `#` as a quote. Double it.
- On Android, an elevated child of an `overflow: 'hidden'` parent disappears. An accessibility node that is transparent or off screen is silent: use `AccessibilityInfo.announceForAccessibility`.
- The app resizes. Read the size with `useWindowDimensions`, never once at module scope.
- Android Auto Backup restores SharedPreferences but not SecureStore.
- expo-router sends a bare `/` to the first group, also when `Stack.Protected` hides it, and a replace to a hidden route does nothing. Navigate from an open screen to an explicit route.

Bottom sheets:

- `components/ui/sheet.tsx` wraps TrueSheet. `@gorhom/bottom-sheet` shows nothing in a release build of the New Architecture.
- Never navigate in the tick of a close, and never unmount a sheet that is open. On iOS its controller stays and takes every touch. `useSheetHost()` gives `closeSheet(action)` for work after the close, and `closeSheet(action, action)` when no tap started the close.
- When the close path does not own the open condition, render the sheet through `useSheetPresence(open)`. `app/(tabs)/calendar.tsx` shows the wiring.
