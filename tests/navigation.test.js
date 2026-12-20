const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setup, page, event } = require('./helpers')
const app = require('../frontend/app.json')
const tabs = app.tabBar.list.map(item => item.pagePath)
const file = (route, ext) => path.resolve(__dirname, '../frontend', route + '.' + ext)

test('R1 四个 Tab 与注册页文件齐全，WXML 事件均有对应页面方法', () => {
  assert.deepEqual(tabs, ['pages/index/index', 'pages/library/library', 'pages/plan/plan', 'pages/analysis/analysis'])
  assert.equal(app.pages[0], tabs[0])
  assert.equal(new Set(app.pages).size, app.pages.length)
  for (const tab of tabs) assert.ok(app.pages.includes(tab), tab)
  for (const route of app.pages) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      assert.ok(fs.existsSync(file(route, ext)), route + '.' + ext)
    }
    // 这里只取 Page 注册对象，不触发 onLoad、onShow 或定时器。
    let config
    global.Page = value => { config = value }
    const js = file(route, 'js')
    delete require.cache[js]
    require(js)
    assert.ok(config, route)
    const markup = fs.readFileSync(file(route, 'wxml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')
    const binding = /\s(?:capture-)?(?:bind|catch|mut-bind):?[\w-]+\s*=\s*["']([^"']+)["']/g
    for (const [, handler] of markup.matchAll(binding)) {
      assert.equal(typeof config[handler], 'function', route + ' 缺少事件方法 ' + handler)
    }
  }
})

test('R1 从首页真实事件进入全部九页，区分 Tab 与普通页并传递笔记、计时参数', async t => {
  const { routes } = setup()
  const visited = new Set()
  // 检查页面实际调用的微信导航方法，按路由给目标页传参。
  for (const method of ['switchTab', 'navigateTo']) {
    const navigate = wx[method]
    wx[method] = options => {
      const route = options.url.split('?')[0].slice(1)
      assert.equal(tabs.includes(route), method === 'switchTab', options.url)
      navigate(options)
    }
  }
  async function enter(name, url) {
    assert.ok(url, '未触发跳转到 ' + name)
    const [pathname, query] = url.split('?')
    const route = pathname.slice(1)
    assert.equal(route, 'pages/' + name + '/' + name)
    assert.ok(app.pages.includes(route))
    const instance = page(name, Object.fromEntries(new URLSearchParams(query)))
    t.after(() => instance.onUnload?.())
    // 等待本地计划 Promise 完成，避免只检查到加载中的空壳。
    await new Promise(resolve => setImmediate(resolve))
    const data = instance.data
    assert.ok(!data.loading && !data.loadError && !data.error && !data.planError, route)
    visited.add(route)
    return instance
  }
  const home = await enter('index', '/' + app.pages[0])
  const markup = fs.readFileSync(file(app.pages[0], 'wxml'), 'utf8')
  function tap(action, name) {
    assert.ok(markup.includes('data-action="' + action + '"'), action)
    home.openEntry(event({ action }))
    return enter(name, routes.pop())
  }
  const list = await tap('library', 'library')
  const first = list.data.filteredNotes[0]
  list.openNote(event({ id: first.id }))
  const detail = await enter('note-detail', routes.pop())
  assert.equal(detail.data.note.id, first.id)
  detail.editNote()
  const edit = await enter('note-edit', routes.pop())
  assert.equal(edit.data.title, first.title)
  assert.equal((await tap('manual', 'note-edit')).data.editing, false)
  assert.equal((await tap('profile', 'profile')).data.tab, 'overview')
  assert.equal((await tap('review', 'review')).data.count, home.data.reviewCount)
  assert.equal((await tap('stats', 'analysis')).data.calendar.length, 28)
  const plan = await tap('plan', 'plan')
  assert.equal(plan.data.plan.minutes, home.data.plan.minutes)
  const focus = await tap('practice', 'focus')
  assert.equal(focus.task.section, home.data.first.id)
  assert.equal(focus.task.minutes, home.data.first.practiceMinutes)
  assert.equal(visited.size, 9)
  assert.deepEqual(visited, new Set(app.pages))
})
