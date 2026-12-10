import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

export async function checkAdminBrowser({ gateway, password, adminEmail, managerEmail, workerEmail, citizenEmail }) {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url))
  const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
    '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname.startsWith('/api/')) {
        const headers = { ...req.headers, host: new URL(gateway).host }
        // Identity's development allowlist uses 5173. This proxy only forwards to the isolated Gateway.
        if (headers.origin) headers.origin = 'http://127.0.0.1:5173'
        const payload = []
        for await (const part of req) payload.push(part)
        const upstream = await fetch(gateway + req.url, { method: req.method, headers,
          ...(payload.length && { body: Buffer.concat(payload) }) })
        const result = Object.fromEntries(upstream.headers)
        delete result['content-encoding']
        delete result['content-length']
        res.writeHead(upstream.status, result)
        res.end(Buffer.from(await upstream.arrayBuffer()))
        return
      }
      const file = resolve(dist, extname(url.pathname) ? '.' + url.pathname : 'index.html')
      if (!file.startsWith(dist)) { res.writeHead(404).end(); return }
      const content = await readFile(file)
      res.writeHead(200, { 'content-type': mime[extname(file)] ?? 'application/octet-stream' }).end(content)
    } catch { res.writeHead(503).end() }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  const profile = await mkdtemp(join(tmpdir(), 'urbango-admin-browser-'))
  const chrome = spawn(process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ['--headless=new', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'],
    { stdio: 'ignore', windowsHide: true })
  let connection
  try {
    async function until(work, label) {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await work().catch(() => false)) return
        await delay(100)
      }
      throw new Error(label)
    }
    let port
    await until(async () => { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; return port }, 'Inicio Chrome')
    const [page] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
    connection = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve) => connection.addEventListener('open', resolve, { once: true }))
    let id = 0
    const requests = new Map()
    connection.addEventListener('message', ({ data }) => {
      const result = JSON.parse(data)
      const request = requests.get(result.id)
      if (request) {
        requests.delete(result.id)
        if (result.error) request.reject(new Error(result.error.message))
        else request.resolve(result.result)
      }
    })
    const command = (method, params = {}) => new Promise((resolve, reject) => {
      requests.set(++id, { resolve, reject })
      connection.send(JSON.stringify({ method, params, id }))
    })
    const run = async (expression) => {
      const reply = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (reply.exceptionDetails) throw new Error('Falló la evaluación del navegador')
      return reply.result.value
    }
    let started = false
    async function go(path) {
      if (!started) {
        started = true
        await command('Page.navigate', { url: base + path })
      } else {
        await run('history.pushState(null, "", ' + JSON.stringify(path) + '); dispatchEvent(new PopStateEvent("popstate"))')
      }
      await delay(350)
    }
    const has = (label) => run('document.body?.innerText.includes(' + JSON.stringify(label) + ')')
    const size = (width, mobile) => command('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile })
    async function login(email, path) {
      await go('/iniciar-sesion')
      await until(() => run('!!document.querySelector("input[name=password]")'), 'Formulario de inicio de sesión')
      await run(`(() => {
        const values = ${JSON.stringify({ email, password })}
        for (const [name, value] of Object.entries(values)) {
          const input = document.querySelector('input[name=' + name + ']')
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value)
          input.dispatchEvent(new Event('input',{bubbles:true}))
        }
        document.querySelector('form').requestSubmit()
      })()`)
      await until(() => run('location.pathname === ' + JSON.stringify(path)), 'Redirección al portal esperado ' + path)
    }
    async function shot(name) {
      if (process.env.ADMIN_TEST_ARTIFACTS) {
        const data = (await command('Page.captureScreenshot', { format: 'png' })).data
        await writeFile(join(process.env.ADMIN_TEST_ARTIFACTS, name + '.png'), Buffer.from(data, 'base64'))
      }
    }
    await command('Page.enable')
    await size(1280, false)
    await login(adminEmail, '/admin')
    await until(() => has('Ver estadísticas generales'), 'Dashboard cargado con datos de la API')
    await run(`Array.from(document.querySelectorAll('summary')).find(item => item.textContent.trim() === 'Ver estadísticas generales').click()`)
    await until(() => run(`(() => {
      const rows = Array.from(document.querySelectorAll('.system-admin-metrics dt'))
      const metric = rows.find(item => item.textContent.trim() === 'Municipios activos')
      const count = metric?.nextElementSibling?.textContent.trim()
      return !!metric && metric.closest('details')?.open === true && /^\\d+$/.test(count ?? '') && Number(count) >= 1
    })()`), 'Dashboard con resultado real')
    assert.ok(await run('!document.querySelector("nav a[href^=\'/ciudadano\']")'))
    await shot('admin-desktop')
    await run("document.querySelector('nav a[href=\"/admin/municipios\"]').focus()")
    await command('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
    await until(() => has('Incorporación territorial'), 'Navegación de teclado a municipios')
    await size(390, true)
    await run("document.querySelector('[aria-label=\"Activar modo oscuro\"]').click()")
    await go('/admin/encargados')
    await until(() => has('Aceptada'), 'Estados de invitación en pantalla')
    assert.ok(await run('!!document.querySelector(".app.dark")'))
    await shot('admin-mobile')
    await go('/admin/auditoria')
    await until(() => has('Activación de cuenta de administrador general'), 'Auditoría con descripción legible')
    await go('/municipio')
    await until(() => has('Esta cuenta no tiene acceso a esta sección'), 'ADMIN carece de acceso municipal automático')
    await login(managerEmail, '/municipio')
    assert.ok(await run('!document.querySelector("nav a[href^=\'/ciudadano\'], nav a[href^=\'/admin\']")'))
    await go('/municipio/personal')
    await shot('municipal-personnel')
    await until(async () => await has('Invitar trabajador') && await has('Aceptada'), 'Personal e invitaciones municipales')
    await go('/admin')
    await until(() => has('Necesitas una cuenta de administración general'), 'Encargado no tiene acceso global')
    await login(workerEmail, '/cuadrilla')
    await until(() => has('Mis trabajos'), 'Portal de trabajador con sesión real')
    await shot('worker-mobile')
    assert.ok(await run('!document.querySelector("nav a[href^=\'/ciudadano\'], nav a[href^=\'/municipio\']")'))
    await go('/municipio/personal')
    await until(() => has('Esta cuenta no tiene acceso a esta sección'), 'Trabajador no administra personal')
    if (citizenEmail) {
      await size(768, false)
      await login(citizenEmail, '/ciudadano')
      assert.ok(await run('!document.querySelector("nav a[href^=\'/admin\'], nav a[href^=\'/municipio\'], nav a[href^=\'/cuadrilla\']")'))
      await shot('citizen-tablet')
      await go('/admin')
      await until(() => has('Necesitas una cuenta de administración general'), 'Ciudadanía sin acceso al portal ADMIN')
    }
    console.log('OK Chrome con API aislada real: ADMIN, geografía, encargados, auditoría, Personal, cuadrillas, teclado, escritorio y tema oscuro móvil')
  } finally {
    connection?.close()
    chrome.kill()
    server.closeAllConnections()
    server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => {})
  }
}
