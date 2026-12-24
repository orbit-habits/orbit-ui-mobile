const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");
const fs = require("fs");
const { draggableFlatListNativeAdapter } = require('./scripts/draggable-flatlist-resolver.js');

const monorepoRoot = path.resolve(__dirname, "../..");
const realMonorepoRoot = fs.realpathSync.native(monorepoRoot);
const mobileModules = path.resolve(__dirname, "node_modules");
const rootModules = path.resolve(monorepoRoot, "node_modules");
const realRootModules = path.resolve(realMonorepoRoot, "node_modules");

const config = getDefaultConfig(__dirname);

// Watch the monorepo root for packages/shared changes
config.watchFolders = Array.from(new Set([monorepoRoot, realMonorepoRoot]));

// Pin the server root to the app directory so Metro resolves the entry file
// relative to apps/mobile, not the monorepo root (C:\orbit).
// Without this, @expo/config's getMetroServerRoot walks up to the workspace
// root and entry-file resolution fails in release builds.
// The dev server keeps the monorepo root: it serves each lazy `import()` as a bundle URL
// relative to the server root, and a file of packages/shared sits outside apps/mobile, so
// its URL loses the `../..` and Metro answers "Unable to resolve module" (chat history and send).
if (process.env.NODE_ENV !== "development") {
  config.server = { ...config.server, unstable_serverRoot: __dirname };
}

config.resolver.assetExts = [...config.resolver.assetExts, "bin"];

// Resolve node_modules from the app first, then monorepo root
config.resolver.nodeModulesPaths = Array.from(new Set([mobileModules, rootModules, realRootModules]));

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const adapter = draggableFlatListNativeAdapter(moduleName, context.originModulePath, platform);
  return adapter
    ? { type: 'sourceFile', filePath: adapter }
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
