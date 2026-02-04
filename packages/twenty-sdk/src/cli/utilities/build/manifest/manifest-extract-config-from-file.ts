import { type ValidationResult } from '@/sdk';
import * as esbuild from 'esbuild';
import * as fs from 'fs-extra';
import { createRequire } from 'module';
import path from 'path';
import { getQuickJS } from 'quickjs-emscripten';
import { isDefined, isPlainObject } from 'twenty-shared/utils';

export const extractManifestFromFile = async <T>({
  filePath,
  appPath,
}: {
  filePath: string;
  appPath: string;
}): Promise<ValidationResult<T>> => {
  const module = await loadModule({ filePath, appPath });

  return extractDefaultConfigFromModuleOrThrow<T>(module, filePath);
};

const loadModule = async ({
  filePath,
  appPath,
}: {
  filePath: string;
  appPath: string;
}): Promise<Record<string, unknown>> => {
  const tsconfigPath = path.join(appPath, 'tsconfig.json');
  const hasTsconfig = await fs.pathExists(tsconfigPath);

  // Resolve react from the app's node_modules for the alias
  const appRequire = createRequire(path.join(appPath, 'package.json'));
  let reactPath: string | undefined;
  let reactDomPath: string | undefined;

  try {
    reactPath = path.dirname(appRequire.resolve('react/package.json'));
    reactDomPath = path.dirname(appRequire.resolve('react-dom/package.json'));
  } catch {
    // React not installed in app, will be bundled if used
  }

  const appNodeModulesPath = path.join(appPath, 'node_modules');

  const result = await esbuild.build({
    entryPoints: [filePath],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: '__TWENTY_MANIFEST_MODULE__',
    platform: 'neutral',
    target: 'es2020',
    mainFields: ['module', 'main'],
    jsx: 'automatic',
    tsconfig: hasTsconfig ? tsconfigPath : undefined,
    nodePaths: [appNodeModulesPath],
    alias: {
      ...(reactPath && { react: reactPath }),
      ...(reactDomPath && { 'react-dom': reactDomPath }),
    },
    logLevel: 'silent',
  });

  const code = result.outputFiles[0].text;

  console.log('code', code);
  try {
    const codeExecuted = await executeInQuickJS(code);
    console.log(codeExecuted);
    return codeExecuted;
  } catch (error) {
    console.log('o')
    console.error(error);
    console.log('a')
    throw error;
  }
};

const executeInQuickJS = async (
  code: string,
): Promise<Record<string, unknown>> => {
  const QuickJS = await getQuickJS();
  const vm = QuickJS.newContext();

  try {
    // Polyfill globals needed by React and common libraries
    const polyfills = `
      globalThis.process = {
        env: {
          NODE_ENV: 'production'
        }
      };
      globalThis.crypto = {
        getRandomValues: function(array) {
          for (let i = 0; i < array.length; i++) {
            array[i] = Math.floor(Math.random() * 256);
          }
          return array;
        }
      };
    `;

    const polyfillResult = vm.evalCode(polyfills);

    if (polyfillResult.error) {
      polyfillResult.error.dispose();
    } else {
      polyfillResult.value.dispose();
    }

    // Execute the bundled IIFE code which assigns to __TWENTY_MANIFEST_MODULE__
    const evalResult = vm.evalCode(code);

    if (evalResult.error) {
      const error = vm.dump(evalResult.error);

      evalResult.error.dispose();
      throw new Error(`QuickJS execution error: ${JSON.stringify(error)}`);
    }

    evalResult.value.dispose();

    // Extract the module from the global
    const moduleHandle = vm.getProp(vm.global, '__TWENTY_MANIFEST_MODULE__');
    const module = vm.dump(moduleHandle) as Record<string, unknown>;

    moduleHandle.dispose();

    return module;
  } finally {
    vm.dispose();
  }
};

const extractDefaultConfigFromModuleOrThrow = <T>(
  module: Record<string, unknown>,
  filePath: string,
): ValidationResult<T> => {
  if (isDefined(module.default) && isPlainObject(module.default)) {
    return module.default as ValidationResult<T>;
  }

  throw new Error(
    `Config file ${filePath} must export a config object default export`,
  );
};
