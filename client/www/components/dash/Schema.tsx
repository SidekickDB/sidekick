import {
  CodeEditor,
  Fence,
  Label,
  SectionHeading,
  Select,
} from '@/components/dash/ui';
import { DBAttr } from '@/lib/types';
import {
  apiSchemaToSidekickSchemaDef,
  generateSchemaTypescriptFile,
} from '@sidekickdb/platform';
import { Monaco } from '@monaco-editor/react';
import { useState } from 'react';
import Highlight, { defaultProps, Prism } from 'prism-react-renderer';

import { attrsToSchema } from '@/lib/schema';
import { ExternalLinkIcon } from 'lucide-react';
import { addSidekickLibs } from '@/lib/monaco';
import { useDarkMode } from './DarkModeToggle';

type Pkg =
  | '@sidekickdb/core'
  | '@sidekickdb/react'
  | '@sidekickdb/react-native'
  | '@sidekickdb/admin';

function attrsToTsFile(attrs: Record<string, DBAttr>, pkg: Pkg) {
  const schema = apiSchemaToSidekickSchemaDef(
    attrsToSchema(Object.values(attrs)),
  );

  return generateSchemaTypescriptFile(schema, schema, pkg);
}

export function Schema({ attrs }: { attrs: Record<string, DBAttr> | null }) {
  const [pkg, setPkg] = useState<
    | '@sidekickdb/core'
    | '@sidekickdb/admin'
    | '@sidekickdb/react'
    | '@sidekickdb/react-native'
  >('@sidekickdb/core');

  const onMount = (_editor: any, monaco: Monaco) => {
    addSidekickLibs(monaco);
  };

  const { darkMode } = useDarkMode();

  // SidekickDB: Solid Glass's token classes and a lucide icon instead of
  // grey classes and a Heroicon.
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div className="border-border flex min-h-0 flex-col gap-4 border-r p-4 text-sm md:text-base lg:basis-96">
        <SectionHeading>Schema</SectionHeading>
        <p>This is the schema for your app in code form.</p>
        <p>
          We recommend you use the{' '}
          <code className="tracking-tight">@sidekickdb/cli</code> to push and
          pull changes to your schema:
        </p>
        <p>
          <div className="bg-card overflow-auto rounded-lg text-sm">
            <Fence
              darkMode={darkMode}
              copyable
              className="border-none!"
              code={`npx @sidekickdb/cli@latest pull`}
              language="bash"
            />
          </div>
        </p>
        <p>
          <a
            className="flex items-baseline gap-1 underline"
            target="_blank"
            href="/docs/modeling-data#schema-as-code"
          >
            Learn more in the docs
            <ExternalLinkIcon className="size-3" />
          </a>
        </p>
      </div>
      <div className="flex w-full flex-1 flex-col justify-start">
        <div className="border-border bg-muted flex items-center justify-between gap-4 border-b px-4 py-2">
          <div className="font-mono text-sm">sidekick.schema.ts</div>

          <div className="flex items-center gap-2">
            <Label>Package</Label>
            <Select
              value={pkg}
              options={[
                { label: '@sidekickdb/core', value: '@sidekickdb/core' },
                { label: '@sidekickdb/react', value: '@sidekickdb/react' },
                {
                  label: '@sidekickdb/react-native',
                  value: '@sidekickdb/react-native',
                },
                { label: '@sidekickdb/admin', value: '@sidekickdb/admin' },
              ]}
              onChange={(o) => {
                if (o) {
                  setPkg(o.value);
                }
              }}
            />
          </div>
        </div>
        <div className="grow">
          <CodeEditor
            darkMode={darkMode}
            readOnly={true}
            onChange={() => null}
            language="typescript"
            value={
              attrs ? attrsToTsFile(attrs, pkg) : '/* Loading schema... */'
            }
            onMount={onMount}
          />
        </div>
      </div>
    </div>
  );
}
