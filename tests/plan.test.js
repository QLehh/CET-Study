const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, page, event } = require('./helpers')
const { switchExam } = require('../frontend/utils/exam')
const { day } = require('../frontend/utils/review')
const store = require('../frontend/utils/noteStore')
const service = require('../frontend/utils/plan')
const { saveGoal, saveMock } = require('../frontend/utils/profile')
const { allocate } = require('../frontend/mock/plan')

test('T11 档案、错因、手调和考试隔离', async () => {
  setup()
  saveGoal({ minutes: 45, examDate: '', target: [165, 176, 179] })
  saveMock({ date: day(), name: '模拟一', scores: [138, 162, 162] })
  for (let i = 0; i < 7; i++) store.addNote({
    title: '题面', summary: '答案', source: '真题', categoryId: i < 4 ? 'listening' : 'mistake', reason: '转折'
  })
  const input = service.buildInput()
  assert.deepEqual(input.errors, [4, 3, 0])
  assert.ok(!JSON.stringify(input).includes('题面'))
  const result = await service.todayPlan()
  assert.equal(result.gap, 58)
  assert.deepEqual(result.rows.map(row => row.minutes), [20, 15, 10])
  const custom = [25, 10, 10]
  await service.todayPlan({ adjust: true, custom, reviewFirst: false })
  switchExam('cet4')
  assert.deepEqual(store.getNotes(), [])
  assert.equal((await service.todayPlan()).scores, null)
  switchExam('cet6')
  assert.deepEqual((await service.todayPlan()).custom, custom)
  assert.equal(store.getNotes().length, 13)
})

test('T11/E02 请求替身捕获路径、超时、服务错误、错误总和和重试', async () => {
  setup()
  const input = service.buildInput()
  const send = () => service.requestPlan(input, 'https://test.invalid')
  wx.request = o => {
    assert.equal(o.url, 'https://test.invalid/api/plan')
    assert.equal(o.method, 'POST')
    assert.equal(o.timeout, 8000)
    o.fail()
  }
  await assert.rejects(send, /连接/)
  wx.request = o => o.success({ statusCode: 500 })
  await assert.rejects(send, /暂不可用/)
  const data = allocate(input)
  wx.request = o => o.success({ statusCode: 200, data })
  data.sections[1].minutes++
  await assert.rejects(send, /总时长/)
  data.sections[1].minutes--
  assert.deepEqual(await send(), data)
})

test('T11 页面加载失败可重试，手动分配未满不提交，已做的卡消减', async t => {
  const { routes } = setup()
  const original = service.todayPlan
  const stub = t.mock.method(service, 'todayPlan', async () => { throw new Error('模拟超时') })
  const plan = page('plan')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(plan.data.error, '模拟超时')
  assert.equal(plan.data.loading, false)
  stub.mock.restore()
  await plan.load()
  plan.adjust()
  plan.change(event({ index: 0, step: -5 }))
  assert.equal(plan.data.assigned, 40)
  assert.equal(plan.save(), undefined)
  plan.cancel()
  plan.review(event({ index: 0 }))
  assert.match(routes.pop(), /section=listening/)
  const note = store.getNotes().find(n => n.categoryId === 'listening')
  store.submitReview({ noteId: note.id, scheduleId: note.scheduleId,
    operationId: 'one', mode: 'scheduled', rating: 'forgot' })
  const updated = await original()
  assert.equal(updated.rows[0].ids.length, 0)
  assert.equal(updated.rows[0].completed, 1)
  assert.equal(updated.locked, true)
})
