const test = require('node:test')
const assert = require('node:assert/strict')
const { setup, page, event } = require('./helpers')
const { config } = require('../frontend/utils/api')
const service = require('../frontend/utils/plan')
const { allocate } = require('../frontend/mock/plan')
const { switchExam } = require('../frontend/utils/exam')
const store = require('../frontend/utils/noteStore')
const { saveTask } = require('../frontend/utils/focus')
const { day } = require('../frontend/utils/review')
const ready = () => new Promise(resolve => setImmediate(resolve))
const word = { source: 'ai', meaning: '占……比例', example: 'Cars account for half.', translation: '汽车占一半。' }
const input = (editor, field, value) => editor.onInput(event({ field }, value))

function initialize(t) {
  const env = setup()
  switchExam('cet4')
  config.baseUrl = 'https://test.invalid'
  t.after(() => { config.baseUrl = '' })
  return env
}

test('T08 预览、取消、校对、单次追加与保存，详情和加练共用最终内容', async t => {
  initialize(t)
  const context = 'Online sales account for 30% of revenue.'
  const edit = page('note-edit', { categoryId: 'vocabulary' })
  input(edit, 'title', ' account for ')
  input(edit, 'context', context)
  input(edit, 'summary', '旧文')
  wx.request = request => {
    assert.deepEqual(request.data, { term: 'account for', context })
    assert.ok(request.url.endsWith('/api/vocabulary/complete'))
    request.success({ statusCode: 200, data: word })
  }
  await edit.suggest()
  edit.dismiss()
  assert.equal(edit.data.summary, '旧文')
  await edit.suggest()
  edit.adjustCandidate()
  edit.editCandidate(event({}, '我的释义'))
  edit.accept()
  edit.accept()
  assert.equal(edit.data.summary, ['旧文', context, '我的释义'].join('\n'))
  assert.equal(store.getNotes().length, 0)
  let route
  wx.redirectTo = o => { route = o.url }
  edit.saveNote()
  edit.saveNote()
  const [note] = store.getNotes()
  assert.equal(store.getNotes().length, 1)
  assert.ok(route.endsWith('id=' + note.id))
  const detail = page('note-detail', { id: note.id })
  assert.equal(detail.data.answer, '旧文\n我的释义')
  assert.ok(note.assisted)
  const review = page('review', { id: note.id })
  t.after(() => review.onUnload())
  assert.ok(review.data.practice)
  review.reveal()
  assert.equal(review.data.reference, detail.data.answer)
  review.rate(event({ id: 'remembered', token: review.data.token }))
  assert.equal(store.getNotes()[0].dueDate, note.dueDate)
})

test('E01–04 空词、换词、超时、缺译文、超长与草稿恢复', async t => {
  initialize(t)
  const edit = page('note-edit', { categoryId: 'vocabulary' })
  const calls = []
  wx.request = o => calls.push(o)
  input(edit, 'title', '  ')
  await edit.suggest()
  assert.equal(calls.length, 0)
  input(edit, 'title', 'one')
  const old = edit.suggest()
  await edit.suggest()
  assert.equal(calls.length, 1)
  input(edit, 'title', 'two')
  const latest = edit.suggest()
  calls[0].success({ statusCode: 200, data: word })
  await old
  assert.ok(edit.data.requesting)
  assert.equal(edit.data.candidate, null)
  assert.deepEqual(calls[1].data, { term: 'two' })
  calls[1].fail({ errMsg: 'timeout' })
  await latest
  assert.match(edit.data.aiError, /超时/)
  wx.request = o => o.success({ statusCode: 200, data: { ...word, translation: ' ' } })
  await edit.suggest()
  assert.match(edit.data.aiError, /不完整/)
  wx.request = o => o.success({ statusCode: 200, data: word })
  input(edit, 'summary', '字'.repeat(5000))
  await edit.suggest()
  edit.accept()
  assert.ok(edit.data.candidate)
  assert.equal(edit.data.summary.length, 5000)
  edit.onUnload()
  const reopened = page('note-edit', { categoryId: 'vocabulary' })
  assert.equal(reopened.data.summary.length, 5000)
  assert.equal(reopened.data.candidate, null)
  switchExam('cet6')
  assert.equal(page('note-edit', { categoryId: 'vocabulary' }).data.title, '')
})

function reply(request) {
  const ai = request.data.mode === 'ai'
  const plan = allocate({ ...request.data, custom: ai ? [25,10,10] : request.data.custom })
  plan.source = ai ? 'ai' : request.data.custom ? 'manual' : 'rule'
  plan.reason = '练习听力'
  plan.sections.forEach(row => { row.exercise = '听写并复述' })
  request.success({ statusCode: 200, data: plan })
}

test('T11 推荐预览不写入，采纳后首页、计时同步，重置不提交，手调替换来源', async t => {
  initialize(t)
  wx.request = reply
  const view = page('plan')
  await ready()
  await view.recommend()
  assert.deepEqual(view.data.preview.rows.map(r => r.delta), [10,-5,-5])
  assert.equal((await service.todayPlan()).source, 'rule')
  view.dismiss()
  await view.recommend()
  await view.adopt()
  const home = page('index')
  await ready()
  assert.equal(home.data.plan.source, 'ai')
  assert.equal(home.data.first.practiceMinutes, 25)
  const focus = page('focus', { section: 'listening', minutes: '25' })
  assert.equal(focus.data.instruction, '听写并复述')
  view.adjust()
  view.change(event({ index: 0, step: -5 }))
  assert.equal(view.data.assigned, 40)
  view.reset()
  assert.equal(view.data.assigned, 45)
  assert.equal((await service.todayPlan()).source, 'ai')
  view.change(event({ index: 0, step: -5 }))
  view.change(event({ index: 1, step: 5 }))
  await view.save()
  assert.equal(view.data.plan.source, 'manual')
  assert.deepEqual(view.data.plan.rows.map(r => r.minutes), [20,15,10])
})

test('E03/E04 无效推荐、开练后过期预览和考试切换', async t => {
  initialize(t)
  wx.request = reply
  const plan = await service.todayPlan()
  wx.request = o => o.success({ statusCode: 200, data: { ...allocate(o.data), source: 'ai' } })
  await assert.rejects(service.recommend(plan.version), /不完整/)
  wx.request = reply
  const candidate = await service.recommend(plan.version)
  switchExam('cet6')
  assert.throws(() => service.adopt(candidate), /变化/)
  switchExam('cet4')
  saveTask({ date: day(), section: 'reading', minutes: 15, done: false, segments: [] })
  assert.throws(() => service.adopt(candidate), /变化/)
  assert.equal((await service.todayPlan()).locked, true)
  assert.equal((await service.todayPlan()).source, 'rule')
})

test('T10 错因回查只显示近两周匹配记录，收藏和等级筛选可叠加', () => {
  setup()
  switchExam('cet4')
  const fields = { categoryId: 'mistake', title: '题面', summary: '答案', source: '真题' }
  const note = store.addNote({ ...fields, reason: '漏看转折' })
  store.addNote({ ...fields, reason: '定位偏差' })
  const view = page('analysis')
  view.openReason(event({ name: note.reason }))
  const library = page('library')
  assert.equal(library.data.matches, 1)
  library.toggleFilter(event({ field: 'favorites' }))
  assert.equal(library.data.matches, 0)
  page('note-detail', { id: note.id }).favorite()
  library.onShow()
  assert.equal(library.data.matches, 1)
  library.toggleFilter(event({ field: 'selectedLevels', value: 2 }))
  assert.equal(library.data.matches, 0)
  library.resetFilters()
  assert.equal(library.data.matches, 2)
})

test('T01 成绩先保存，只存成绩保留任务，再确认调整切换规则分配', async () => {
  const { routes } = setup()
  switchExam('cet4')
  require('../frontend/utils/profile').saveGoal({ minutes: 45, target: [165,176,179], examDate: '' })
  const original = await service.todayPlan()
  const form = page('profile', { tab: 'score' })
  for (const confirm of [false, true]) {
    form.setData({ name: '试卷' + confirm, score: ['100','176','179'], syncPlan: true })
    wx.showModal = options => {
      assert.match(options.content, /听力 15 → 35/)
      options.success({ confirm })
    }
    form.submitScore()
    assert.equal(routes.pop(), '/pages/analysis/analysis')
    assert.equal(page('analysis').data.tab, 'score')
    const result = await service.todayPlan()
    assert.equal(result.rows[0].minutes, confirm ? 35 : original.rows[0].minutes)
    assert.equal(result.scores, 455)
  }
})

test('T11 采纳写入失败保留预览和原方案，恢复存储后重试', async t => {
  initialize(t)
  wx.request = reply
  const view = page('plan')
  await ready()
  await view.recommend()
  const write = wx.setStorageSync
  wx.setStorageSync = () => { throw new Error('空间不足') }
  view.adopt()
  assert.ok(view.data.preview)
  assert.equal((await service.todayPlan()).source, 'rule')
  wx.setStorageSync = write
  await view.adopt()
  assert.equal(view.data.preview, null)
  assert.equal(view.data.plan.source, 'ai')
})
