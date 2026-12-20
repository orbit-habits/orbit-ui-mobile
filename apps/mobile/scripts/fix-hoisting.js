/**
 * Fixes npm workspace hoisting issues for the mobile app. Solution: Create symlinks so
 * hoisted packages resolve the correct versions.
 */
const fs = require("fs");
const path = require("path");

const mobileNodeModules = path.resolve(__dirname, "..", "node_modules");
const rootNodeModules = path.resolve(__dirname, "..", "..", "..", "node_modules");

// A relative link keeps its target when the checkout moves or is copied. Windows makes a junction, which needs a full path.
function link(src, dst) {
  fs.symlinkSync(process.platform === "win32" ? src : path.relative(path.dirname(dst), src), dst, "junction");
}

function symlink(targetPkg, intoPkg) {
  const src = path.join(mobileNodeModules, targetPkg);
  const destDir = path.join(rootNodeModules, intoPkg, "node_modules");
  const dst = path.join(destDir, targetPkg);

  if (!fs.existsSync(src)) {
    return;
  }

  fs.mkdirSync(destDir, { recursive: true });
  try {
    fs.rmSync(dst, { recursive: true, force: true });
  } catch {
    // WHY: When the old path stays, symlinkSync below throws EEXIST: https://nodejs.org/api/fs.html#fssymlinksynctarget-path-type-callback
  }
  link(src, dst);
}

// @expo/cli is hoisted to the root node_modules, but react-native lives only in
// mobile/node_modules. The mobile scripts set EXPO_NO_METRO_WORKSPACE_ROOT=1, so
// Expo's Metro server root becomes the app dir and the root-hoisted CLI resolves
// react-native from the root — which fails unless react-native is reachable there.
function symlinkToRoot(targetPkg) {
  const src = path.join(mobileNodeModules, targetPkg);
  const dst = path.join(rootNodeModules, targetPkg);

  if (!fs.existsSync(src) || fs.existsSync(dst)) {
    return;
  }

  link(src, dst);
}

// react-native-worklets needs react-native (used by reanimated 4.x)
symlink("react-native", "react-native-worklets");

// @expo/cli (root-hoisted) resolves react-native from the root during Metro bundling
symlinkToRoot("react-native");
