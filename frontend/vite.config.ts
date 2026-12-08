import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const proxy = {
    '/api': {
      target:
        process.env.VITE_API_PROXY_TARGET ||
        env.VITE_API_PROXY_TARGET ||
        'http://localhost:8080',
      changeOrigin: true,
    },
  }
  return {
    plugins: [react(), {
      name: 'urbango-offline-shell',
      apply: 'build',
      async writeBundle(options, bundle) {
        const directory = resolve(options.dir ?? 'dist')
        const template = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8')
        const names = [...new Set([...Object.keys(bundle), ...await readdir(directory)])].filter((name) =>
          /^(index\.html|offline\.html|manifest\.webmanifest|pwa-[\w-]+\.png|favicon\.png|assets\/.+)$/.test(name)).sort()
        const checksum = createHash('sha256').update(template)
        for (const name of names) checksum.update(name).update(await readFile(resolve(directory, name)))
        const worker = template.replace('__BUILD_VERSION__', checksum.digest('hex').slice(0, 16))
          .replace('__SHELL_ASSETS__', JSON.stringify(names.map((name) => '/' + name)))
        await writeFile(resolve(directory, 'sw.js'), worker)
      },
    }],
    server: { host: '0.0.0.0', port: 5173, strictPort: true, proxy },
    preview: { host: '0.0.0.0', port: 4173, proxy },
  }
})
