import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import react from '@vitejs/plugin-react-swc';
import { resolve } from 'path';
import dts from 'unplugin-dts/vite';
// SidekickDB: lets the stylesheet work inside StyleMe's shadow root.
import shadowHost from './shadow-host.mjs';

import { peerDependencies, dependencies } from './package.json';

export default defineConfig(({ mode }) => ({
  clearScreen: false,
  plugins: [react({}), tailwindcss({ optimize: true }), dts({})],
  css: { postcss: { plugins: [shadowHost()] } },
  resolve: {
    alias: {
      '@lib': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    minify: mode !== 'development',
    target: 'esnext',
    emptyOutDir: mode !== 'development',
    cssCodeSplit: true,
    lib: {
      formats: ['es', 'cjs'],
      entry: [
        resolve(__dirname, 'src', 'index.tsx'),
        resolve(__dirname, 'src', 'style.css'),
      ],
      // SidekickDB: each module keeps its path (see preserveModules below).
      // The bundled prism-react-renderer goes to vendor/, not to a
      // node_modules folder, which npm leaves out of the tarball.
      fileName: (format, entryName) =>
        `${entryName.replace(/^node_modules\/.*\/node_modules\//, 'vendor/')}.${format === 'es' ? 'js' : 'cjs'}`,
    },
    rollupOptions: {
      // SidekickDB: one file per module, with "sideEffects" in package.json,
      // so an app that imports only the old controls or a helper does not
      // also bundle the Explorer and Base UI.
      output: {
        preserveModules: true,
        preserveModulesRoot: 'src',
      },
      external: (id) => {
        // Bundle prism-react-renderer to avoid CJS/ESM interop issues
        if (
          id === 'prism-react-renderer' ||
          id.startsWith('prism-react-renderer/')
        ) {
          return false;
        }
        // Check exact matches and subpath imports (e.g., react/jsx-runtime)
        const allDeps = [
          ...Object.keys(peerDependencies),
          ...Object.keys(dependencies),
        ];
        return allDeps.some((dep) => id === dep || id.startsWith(dep + '/'));
      },
    },
  },
}));
