const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { spawn } = require('node:child_process')
const { createServer } = require('node:http')
const { setTimeout: wait } = require('node:timers/promises')

async function until(fn, label) {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const result = await fn()
    if (result) return result
    await wait(75)
  }
  throw Error('Timed out: ' + label)
}

if (process.argv.includes('--child')) {
  const { app, BrowserWindow } = require('electron')
  const root = process.env.TIDECODE_FIXTURE_ROOT
  const dev = process.env.TIDECODE_FIXTURE_ROLE === 'dev'
  const appData = path.join(root, 'app-data')
  app.setName('TideCode')
  app.setPath('home', path.join(root, 'home'))
  app.setPath('appData', appData)
  app.setPath('userData', path.join(appData, 'TideCode'))
  app.on('browser-window-created', (_, win) => win.setOpacity(0))
  require('../dist-electron/main.cjs')
  app.whenReady().then(async () => {
    const win = await until(() => BrowserWindow.getAllWindows().find(w => {
      const url = w.webContents.getURL()
      return dev ? url === process.env.VITE_DEV_SERVER_URL : url.includes('/index.html')
    }), 'main window')
    const result = await until(async () => {
      try { return await win.webContents.executeJavaScript('(async()=>{const settings=await window.tidecodeSettings?.read(); if(!settings?.ok)return null; return window.tidecodeSettings.write({...settings.value,appearance:' + JSON.stringify(dev ? 'dark' : 'light') + ',editorWordWrap:' + JSON.stringify(!dev) + '})})()') }
      catch { return null }
    }, 'settings IPC')
    assert.ok(result.ok, JSON.stringify(result))
    const record = { name: app.getName(), userData: app.getPath('userData'), sessionData: app.getPath('sessionData'), title: win.getTitle() }
    fs.writeFileSync(path.join(root, dev ? 'dev.json' : 'release.json'), JSON.stringify(record))
    await until(() => fs.existsSync(path.join(root, 'stop')), 'parent completion')
    app.quit()
  }).catch(error => { console.error(error); app.exit(1) })
} else {
  async function run() {
    const parent = fs.realpathSync(tmpdir())
    const root = fs.mkdtempSync(path.join(parent, 'tidecode-dev-profile-'))
    const home = path.join(root, 'home'), appData = path.join(root, 'app-data')
    for (const folder of [home, appData, path.join(appData, 'TideCode')]) fs.mkdirSync(folder)
    const server = createServer((_req,res) => { res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>TideCode</title><body>Development fixture</body>') })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const children = []
    const records = []
    try {
      for (const role of ['release','dev']) {
        const env = { ...process.env, HOME: home, USERPROFILE: home, TIDECODE_FIXTURE_ROOT: root, TIDECODE_FIXTURE_ROLE: role }
        delete env.VITE_DEV_SERVER_URL
        if (role === 'dev') env.VITE_DEV_SERVER_URL = 'http://127.0.0.1:' + server.address().port + '/'
        const child = spawn(require('electron'), [__filename,'--child'], { env, windowsHide:true, stdio:['ignore','pipe','pipe'] })
        let logs = ''
        child.stdout.on('data', chunk => { logs += chunk.toString() })
        child.stderr.on('data', chunk => { logs += chunk.toString() })
        const exited = new Promise(resolve => child.once('exit', resolve))
        children.push({child,exited,logs:()=>logs})
        const filename = path.join(root, role + '.json')
        const record = await until(() => {
          if(child.exitCode !== null) throw Error(role + ' exited early: ' + logs)
          try { return JSON.parse(fs.readFileSync(filename,'utf8')) } catch { return null }
        }, role + ' startup')
        records.push(record)
      }
      const [release,dev] = records
      assert.equal(release.name, 'TideCode')
      assert.equal(dev.name, 'TideCode Dev')
      assert.equal(dev.title, 'TideCode Dev')
      assert.equal(release.userData, path.join(appData,'TideCode'))
      assert.equal(dev.userData, path.join(appData,'TideCode Dev'))
      assert.equal(dev.sessionData, dev.userData)
      assert.ok(children.every(({child})=>child.exitCode===null),'Both apps remain running simultaneously')
      const releaseSettings = JSON.parse(fs.readFileSync(path.join(home,'.tidecode','settings.json'),'utf8'))
      const devSettings = JSON.parse(fs.readFileSync(path.join(home,'.tidecode','dev','settings.json'),'utf8'))
      assert.equal(releaseSettings.appearance,'light')
      assert.equal(devSettings.appearance,'dark')
      assert.equal(releaseSettings.editorWordWrap,true)
      assert.equal(devSettings.editorWordWrap,false)
      fs.writeFileSync(path.join(root,'stop'),'')
      assert.deepEqual(await Promise.all(children.map(({exited})=>exited)),[0,0])
      console.log('PASS: release and development windows coexist with isolated Chromium data, settings and process locks')
    } finally {
      server.close()
      for (const {child} of children) if(child.exitCode===null) child.kill()
      await Promise.all(children.map(({exited})=>exited))
      const target = fs.realpathSync(root)
      if (path.dirname(target)===parent && path.basename(target).startsWith('tidecode-dev-profile-')) fs.rmSync(target,{recursive:true,force:true})
    }
  }
  run().catch(error=>{console.error(error);process.exitCode=1})
}
