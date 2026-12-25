set -euo pipefail
# build.sh <folder of the checkout>: the production build, with source maps so that a trace can name the file and the line.
cd "$1"
npm install --global "$(node -p "require('./package.json').packageManager")" --no-audit --no-fund
npm ci --prefer-offline --no-audit --fund=false
sed -i "s/productionBrowserSourceMaps: false/productionBrowserSourceMaps: true/; s/widenClientFileUpload: true,/widenClientFileUpload: true, sourcemaps: { disable: true },/" apps/web/next.config.ts
grep -c "productionBrowserSourceMaps: true" apps/web/next.config.ts
cd apps/web
npx next build --webpack
app=.next/standalone/apps/web
mkdir -p $app/.next
cp -R .next/static $app/.next/static
cp -R public $app/public
echo "source maps: $(find $app/.next/static -name '*.js.map' | wc -l)"
tar -C .next/standalone -czf "$RUNNER_TEMP/web.tgz" .
