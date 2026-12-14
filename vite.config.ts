import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'path';
import { defineConfig, PluginOption } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';

export function resolveBuildTargetConfig(env: Record<string, string | undefined> = process.env) {
  const isPortableSingleFile = env.VITE_SINGLE_FILE === 'true';
  return {
    isPortableSingleFile,
    targetMode: isPortableSingleFile ? ('portable_singlefile' as const) : ('web_chunked' as const),
  };
}

export default defineConfig(({ mode }) => {
  const { isPortableSingleFile } = resolveBuildTargetConfig(process.env);
  const isProdBuild = mode === 'production';

  const plugins: PluginOption[] = [
    react(),
    babel({
      presets: [reactCompilerPreset()],
    }),
    tailwindcss(),
  ];

  if (isPortableSingleFile) {
    plugins.push(viteSingleFile({ removeViteModuleLoader: true }));
  } else {
    plugins.push(cloudflare());
  }

  return {
    base: './',
    define: {
      __IS_SINGLE_FILE__: JSON.stringify(isPortableSingleFile),
    },
    plugins,
    esbuild: isProdBuild
      ? {
          drop: ['debugger'],
          pure: ['console.debug'],
        }
      : undefined,
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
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
              !d.includes('vendor-pptx')
          ),
      },
      rollupOptions: isPortableSingleFile
        ? undefined
        : {
            output: {
              manualChunks(id: string) {
                if (!id.includes('node_modules')) return undefined;
                if (id.includes('sql.js')) return 'vendor-sqljs';
                if (id.includes('@google/genai')) return 'vendor-genai';
                if (id.includes('zod')) return 'vendor-zod';
                if (id.includes('echarts') || id.includes('zrender')) return 'vendor-echarts';
                if (id.includes('pdf-lib') || id.includes('@pdf-lib')) return 'vendor-pdf';
                if (id.includes('pptxgenjs')) return 'vendor-pptx';
                if (id.includes('exceljs')) return 'vendor-exceljs';
                if (id.includes('xlsx') || id.includes('jszip')) return 'vendor-xlsx';
                if (id.includes('firebase')) return 'vendor-firebase';
                if (id.includes('lucide-react')) return 'vendor-icons';
                if (id.includes('react-dom') || id.includes('react')) return 'vendor-react';
                return undefined;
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