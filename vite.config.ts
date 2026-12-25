import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'path';
import { defineConfig, PluginOption } from 'vite';

export function resolveBuildTargetConfig(env: Record<string, string | undefined> = process.env) {
  const isPortableSingleFile = env.VITE_SINGLE_FILE === 'true';
  const isTauriBuild = env.VITE_TAURI_BUILD === 'true';
  return {
    isPortableSingleFile,
    isTauriBuild,
    targetMode: isPortableSingleFile ? ('portable_singlefile' as const) : ('web_chunked' as const),
  };
}

export default defineConfig(({ command }) => {
  const { isPortableSingleFile } = resolveBuildTargetConfig(process.env);

  const plugins: PluginOption[] = [
    {
      name: 'exclude-commercial-seeds',
      enforce: 'pre',
      transform(_code, id) {
        if (command !== 'build') return;
        const fixture = /\/(pipelineSeeds|forecastSeeds|dsvSeeds|boTrackingSeeds)\.ts$/.exec(id.replaceAll('\\', '/'))?.[1];
        const exportsByFixture: Record<string, string> = {
          pipelineSeeds: 'PIPELINE_INITIAL_SEEDS', forecastSeeds: 'INITIAL_FORECAST_SEEDS',
          dsvSeeds: 'SEED_DSV_RECORDS', boTrackingSeeds: 'SEED_BO_ORDERS',
        };
        if (fixture) return `export const ${exportsByFixture[fixture]} = [];`;
      },
    },
    react(),
    babel({
      sourceMap: false,
      exclude: [
        /pptxTemplateBase64/,
        /ciscoAccessoriesCatalog/,
        /catalogRules/,
        /forecastSeeds/,
        /versionHistory/,
        /fastTrackDb/,
      ],
      presets: [reactCompilerPreset()],
    }),
    tailwindcss(),
  ];

  if (isPortableSingleFile) {
    plugins.push(viteSingleFile({ removeViteModuleLoader: true }));
  }

  return {
    base: './',
    define: {
      __IS_SINGLE_FILE__: JSON.stringify(isPortableSingleFile),
    },
    plugins,
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      outDir: process.env.VITE_OUT_DIR || 'dist',
      sourcemap: false,
      emptyOutDir: true,
      modulePreload: {
        resolveDependencies: (_filename: string, deps: string[]) =>
          deps.filter(
            (d) =>
              !d.includes('vendor-exceljs') &&
              !d.includes('vendor-xlsx') &&
              !d.includes('vendor-sqljs') &&
              !d.includes('vendor-echarts') &&
              !d.includes('vendor-pdf') &&
              !d.includes('vendor-pptx') &&
              !d.includes('vendor-firebase')
          ),
      },
      rolldownOptions: isPortableSingleFile
        ? undefined
        : {
            output: {
              codeSplitting: {
                groups: [
                  { name: 'vendor-preload', test: /preload-helper/ },
                  { name: 'vendor-sqljs', test: /node_modules[\\/]sql\.js/ },
                  { name: 'vendor-zod', test: /node_modules[\\/]zod/ },
                  { name: 'vendor-echarts', test: /node_modules[\\/](echarts|zrender)/ },
                  { name: 'vendor-pdf', test: /node_modules[\\/](@?pdf-lib)/ },
                  { name: 'vendor-pptx', test: /node_modules[\\/]pptxgenjs/ },
                  { name: 'vendor-exceljs', test: /node_modules[\\/]exceljs/ },
                  { name: 'vendor-xlsx', test: /node_modules[\\/](xlsx|jszip)/ },
                  { name: 'vendor-firebase', test: /node_modules[\\/](@?firebase)/ },
                  { name: 'vendor-icons', test: /node_modules[\\/]lucide-react/ },
                  { name: 'vendor-react', test: /node_modules[\\/](react-dom|react)[\\/]/ },
                ],
              },
            },
          },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});