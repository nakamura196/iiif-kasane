import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateRegistries } from '../../scripts/gen-registries.mjs';
import pkg from './package.json' with { type: 'json' };

generateRegistries();

const src = (p: string) => fileURLToPath(new URL(`./src/${p}`, import.meta.url));

// Dependencies stay as imports (the app that installs the package provides them),
// including subpaths such as 'react/jsx-runtime' or 'three/examples/...'.
const deps = [...Object.keys(pkg.peerDependencies), ...Object.keys(pkg.dependencies)];
const external = (id: string) => deps.some((d) => id === d || id.startsWith(`${d}/`));

// spark (Gaussian splats) and potree-core (point clouds) go into the package instead of being
// dependencies: they require three.js, so npm would install three.js also for apps that show no 3D.
// Their licence notices go along.
const VENDORED: Record<string, string> = { '@sparkjsdev/spark': 'spark', 'potree-core': 'potree-core' };
const vendorName = (id: string | null) =>
  Object.entries(VENDORED).find(([pkgName]) => id?.includes(`/node_modules/${pkgName}/`))?.[1];
const vendorLicenses = (): import('vite').Plugin => ({
  name: 'iiif-viewer-vendor-licenses',
  generateBundle() {
    for (const [pkgName, name] of Object.entries(VENDORED)) {
      const source = readFileSync(new URL(`../../node_modules/${pkgName}/LICENSE`, import.meta.url));
      this.emitFile({ type: 'asset', fileName: `vendor/${name}.LICENSE.txt`, source });
    }
  },
});

// Build of the npm entries ('.' and './core'): one file per source module, so that an app
// only loads what it uses (three.js is fetched only when a 3D Scene is shown).
// Types come from tsc (tsconfig.build.json). The <iiif-viewer> tag is vite.config.ts.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // The worker URL is made relative to the importing file (new URL(..., import.meta.url)).
  base: './',
  plugins: [vendorLicenses()],
  worker: {
    format: 'es',
    rollupOptions: { output: { entryFileNames: 'assets/[name]-[hash].js' } },
  },
  build: {
    outDir: 'dist/lib',
    emptyOutDir: true,
    target: 'es2020',
    minify: false,
    lib: {
      entry: {
        index: src('react/index.ts'),
        core: src('core/index.ts'),
        // the 3D display: three.js and the other 3D packages are needed only by this entry
        scene: src('react/scene.ts'),
      },
      formats: ['es'],
    },
    rollupOptions: {
      external,
      onwarn(warning, defaultHandler) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') return;
        defaultHandler(warning);
      },
      output: {
        preserveModules: true,
        preserveModulesRoot: 'src',
        // npm leaves any node_modules folder out of a package, so give these another place.
        entryFileNames: (chunk) => {
          const vendor = vendorName(chunk.facadeModuleId);
          return vendor ? `vendor/${vendor}.js` : '[name].js';
        },
        // The React parts use hooks; mark them for React Server Components (Next.js App Router).
        // core stays usable on the server.
        banner: (chunk) => (chunk.facadeModuleId?.includes('/src/react/') ? "'use client';" : ''),
      },
    },
  },
});
