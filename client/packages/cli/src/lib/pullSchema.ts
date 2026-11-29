import { FileSystem, HttpClientResponse, Path } from '@effect/platform';
import {
  apiSchemaToSidekickSchemaDef,
  generateSchemaTypescriptFile,
} from '@sidekickdb/platform';
import { Effect, Schema } from 'effect';
import prettier from 'prettier';
import { countEntities, readLocalSchemaFile } from '../old.js';
import { UI } from '../ui/index.ts';
import { getSchemaPathToWrite } from '../util/findConfigCandidates.ts';
import { CurrentApp } from '../context/currentApp.ts';
import { ProjectInfo } from '../context/projectInfo.ts';
import { SidekickHttpAuthed, withCommand } from './http.ts';
import { promptOk } from './ui.ts';
import { ReadSchemaFileError } from './pushSchema.ts';
import { mergeSchema, MergeSchemaError } from '../util/mergeSchema.ts';
import { failOnOldConfigFiles } from '../util/oldConfigFiles.ts';

export const pullSchema = ({
  experimentalTypePreservation,
}: {
  experimentalTypePreservation?: boolean;
}) =>
  Effect.gen(function* () {
    // SidekickDB: stop when only an old-named schema file exists.
    yield* failOnOldConfigFiles(['schema']);
    yield* Effect.log('Pulling schema...');
    const { appId } = yield* CurrentApp;
    const http = yield* SidekickHttpAuthed;

    const schemaResponse = yield* http
      .pipe(withCommand('pull'))
      .get(`/dash/apps/${appId}/schema/pull`)
      .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Any))); // parse result body into "any"

    if (
      !countEntities(schemaResponse.schema.refs) &&
      !countEntities(schemaResponse.schema.blobs)
    ) {
      yield* Effect.log('Schema is empty. Skipping.');
      return;
    }

    const prevSchemaFile = yield* Effect.tryPromise(readLocalSchemaFile).pipe(
      Effect.mapError((err) =>
        ReadSchemaFileError.make({
          message: `Error reading local schema file: ${err}`,
          cause: err,
        }),
      ),
    );
    const shortSchemaPath = getSchemaPathToWrite(prevSchemaFile?.path);
    const path = yield* Path.Path;
    const { pkgDir, sidekickModuleName } = yield* ProjectInfo;
    const schemaPath = path.join(pkgDir, shortSchemaPath);

    if (prevSchemaFile) {
      const shouldContinue = yield* promptOk({
        promptText: `This will overwrite your local ${shortSchemaPath} file, OK to proceed?`,
        modifyOutput: UI.modifiers.yPadding,
        inline: true,
      });
      if (!shouldContinue) return;
    }

    let newSchemaContent = generateSchemaTypescriptFile(
      prevSchemaFile?.schema,
      apiSchemaToSidekickSchemaDef(schemaResponse.schema),
      sidekickModuleName,
    );

    if (prevSchemaFile && experimentalTypePreservation) {
      const fs = yield* FileSystem.FileSystem;
      const oldSchemaContent = yield* fs.readFileString(prevSchemaFile.path);
      newSchemaContent = yield* Effect.try(() =>
        mergeSchema(oldSchemaContent, newSchemaContent),
      ).pipe(
        Effect.mapError((e) => new MergeSchemaError({ message: e.message })),
      );
    }
    yield* writeTypescript(schemaPath, newSchemaContent);
    yield* Effect.log('✅ Wrote schema to ' + shortSchemaPath);
  });

export const writeTypescript = (path: string, content: string) =>
  Effect.gen(function* () {
    const prettierConfig = yield* Effect.tryPromise(() =>
      prettier.resolveConfig(path),
    );
    const formattedCode = yield* Effect.tryPromise(() =>
      prettier.format(content, {
        ...prettierConfig,
        parser: 'typescript',
      }),
    );
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString(path, formattedCode);
  });
