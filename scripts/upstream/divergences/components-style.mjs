export default {
  title: "Components package style: Solid Glass",
  resolve:
    "client/packages/components carries Solid Glass and the shadcn/ui Base UI components in SidekickDB's own files " +
    "(src/styles/solid-glass/, src/components/shadcn/ui/ with the registry copies of combobox, input-group, toggle and toggle-group, src/components/shadow-root.ts, shadow-host.mjs, components.json, " +
    "src/components/explorer/controls.tsx and src/components/explorer/monaco-source.ts with their tests (monaco-source.test.tsx, monaco-source-loader.test.ts), licenses/tailwindcss/, licenses/tw-animate-css/ and licenses/tailwindcss-forms/, src/__tests__/, harness.html and app/harness.tsx with app/HarnessPanel.tsx and app/explorer-parts.tsx), which upstream does not have. " +
    "Keep SidekickDB's src/style.css (Tailwind, tw-animate-css, shadcn/tailwind.css, Solid Glass, the forms plugin; " +
    "no Switzer font, no own dark variant, no border-color rule; the dashboard's --destructive; its ring on highlighted options and on menu rows with the keyboard's focus) and take upstream's new utilities into it. " +
    "Keep the shadowHost() plugin, preserveModules, the fileName function, the sidekick-licences plugin and the dts() options (the exclude of the tests, declarationMap false, the beforeWriteFile that gives relative imports in the declarations their .js file names, the afterBuild that writes their .d.cts twins) in vite.config.ts and \"sideEffects\", \"files\" and the require condition's ./dist/index.d.cts types in package.json, the automatic JSX runtime in tsconfig.json, StyleMe's darkMode prop " +
    "and lazy stylesheet import, the data-sidekick-body attribute on its container (shadow-host.mjs targets it), the Explorer passing darkMode to StyleMe in src/components/explorer/index.tsx, and its monacoPath prop and configureMonacoSource call there. " +
    "Keep SidekickDB's README.md of the package and client/www/app/docs/explorer-component/page.md (the Explorer in a shadow root only, the Monaco CDN default and monacoPath); take from upstream only what is true of SidekickDB's package. " +
    "In src/components/explorer/, keep the imports from ./controls, the Base UI tooltip, menu and Autocomplete parts (on the stock combobox input and list) and the lodash imports from one module per function (lodash/<name>.js: Node's ESM loader cannot take named exports from lodash); port new control uses to the wrappers (explorer/__tests__/controls.test.tsx rejects Radix, Headless UI and controls from ../ui there), keep the link search's pick on a mouse release over the highlighted row, for the primary pointer only (LinkComboboxItem in edit-row-dialog.tsx), and keep query-inspector.tsx deleted. " +
    "Write colours there in Solid Glass's tokens, errors and destructive marks in destructive (the same test rejects gray, neutral, slate, white, hex and red colour classes), and icons from lucide-react. " +
    "Keep the React peer range at ^19.0.0 and the Base UI dependencies in package.json, and regenerate client/pnpm-lock.yaml. " +
    "If upstream bundles another dependency (the external function in vite.config.ts) or compiles another library into src/style.css, add its licence under licenses/, to the plugin's map and to NOTICE (src/__tests__/package-files.test.ts fails until then); a file the package must ship outside dist goes into \"files\". " +
    "Never edit the vendored solid-glass.css or the shadcn/ui copies except as the tests in src/__tests__/solid-glass.test.ts allow: " +
    "the ones client/www also has must equal its copies.",
};
