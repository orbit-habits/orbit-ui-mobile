// WHY: the label check wraps `Text` and `Pressable` of react-native before any other module reads them.
import "./lib/label-watch-start";
import { LogBox } from "react-native";
import "@formatjs/intl-getcanonicallocales/polyfill.js";
import "@formatjs/intl-locale/polyfill.js";
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-pluralrules/locale-data/pt.js";
import "@formatjs/intl-listformat/polyfill.js";
import "@formatjs/intl-listformat/locale-data/en.js";
import "@formatjs/intl-listformat/locale-data/en-GB.js";
import "@formatjs/intl-listformat/locale-data/pt.js";
import "./lib/sentry-init";
import "./lib/repeat-reminder-task";
import "expo-router/entry";

// WHY: the log box covers buttons on a phone that a test drives, and Metro still prints each error
if (process.env.EXPO_PUBLIC_HIDE_LOG_BOX) LogBox.ignoreAllLogs();
