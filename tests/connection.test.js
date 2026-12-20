const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, page, event } = require('./helpers')
const api = require('../frontend/utils/api')
const service = require('../frontend/utils/plan')
const { allocate } = require('../frontend/mock/plan')

test('停服保留本地手调，重试恢复服务，不重复提交', async () => {
  setup()
  api.config.baseUrl = 'http://127.0.0.1:8000'
  wx.request = o => o.fail({ errMsg: 'fail' })
  const local = await service.todayPlan()
  assert.equal(local.offline, true)
  assert.equal(local.reconnect, true)
  const custom = [25, 10, 10]
  const adjusted = await service.todayPlan({ adjust: true, version: local.version, custom, reviewFirst: false })
  assert.equal(adjusted.offline, true)
  assert.equal(adjusted.source, 'manual')
  let calls = 0
  wx.request = o => {
    calls++
    assert.deepEqual(o.data.custom, custom)
    assert.equal(o.data.reviewFirst, false)
    o.success({ statusCode: 200, data: { ...allocate(o.data), source: 'manual' } })
  }
  const recovered = await service.todayPlan({ reconnect: true })
  assert.equal(recovered.offline, false)
  assert.equal(recovered.reconnect, false)
  assert.deepEqual(recovered.rows.map(r => r.minutes), custom)
  await service.todayPlan({ reconnect: true })
  assert.equal(calls, 1)
})

test('旧版缓存可以主动联网，已采纳 AI 方案不被重连覆盖', async () => {
  const { storage } = setup()
  await service.todayPlan()
  const key = require('../frontend/utils/exam').key('plan')
  delete storage.get(key).plan.local
  api.config.baseUrl = 'http://127.0.0.1:8000'
  assert.equal((await service.todayPlan()).reconnect, true)
  let calls = 0
  wx.request = o => {
    calls++
    const plan = allocate(o.data)
    plan.sections.forEach(s => { s.exercise = '练习' })
    o.success({ statusCode: 200, data: { ...plan, source: o.data.mode, reason: '建议' } })
  }
  const connected = await service.todayPlan({ reconnect: true })
  assert.equal(connected.reconnect, false)
  service.adopt(await service.recommend(connected.version))
  const result = await service.todayPlan({ reconnect: true })
  assert.equal(result.source, 'ai')
  assert.equal(result.reconnect, false)
  assert.equal(calls, 2)
})

test('未配置时提醒，语境超限不发送，模型等待时间大于服务端超时', async () => {
  setup()
  api.config.baseUrl = 'http://127.0.0.1:8000'
  const editor = page('note-edit', { categoryId: 'vocabulary' })
  editor.onInput(event({ field: 'title' }, 'fine'))
  editor.onInput(event({ field: 'context' }, 'a'.repeat(1001)))
  let calls = 0
  wx.request = o => {
    calls++
    assert.ok(o.timeout > 25000)
    o.success({ statusCode: 503, data: { code: 'not_configured' } })
  }
  await editor.suggest()
  assert.match(editor.data.aiError, /1000/)
  assert.equal(calls, 0)
  editor.onInput(event({ field: 'context' }, 'fine'))
  await editor.suggest()
  assert.match(editor.data.aiError, /未配置/)
  assert.equal(calls, 1)
  assert.equal(editor.data.requesting, false)
  assert.equal(editor.data.title, 'fine')
})

test('AI 零练习时间可无建议，存在新练习时拒绝缺失建议', async () => {
  setup()
  const data = { ...service.buildInput(), mode: 'ai' }
  const plan = { ...allocate({ ...data, custom: [45, 0, 0] }), source: 'ai', reason: '听力薄弱' }
  wx.request = o => o.success({ statusCode: 200, data: plan })
  const send = () => service.requestPlan(data, 'http://127.0.0.1:8000')
  await assert.rejects(send(), /不完整/)
  plan.sections[0].exercise = '听写'
  assert.deepEqual(await send(), plan)
})
