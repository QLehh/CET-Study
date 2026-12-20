const { exam, key } = require('./exam')
const { day, addDays, dueNotes, estimateSeconds } = require('./review')
const { sections, getNotes, getEvents } = require('./noteStore')
const { getProfile } = require('./profile')
const { getTasks } = require('./focus')
const { allocate } = require('../mock/plan')

// 后端教学时再填写服务地址。页面只依赖统一的计划对象。
const baseUrl = ''
const names = ['精听一段对话', '限时完成一篇阅读', '仿写句型或翻译短文']

function buildInput(profile = getProfile(), notes = getNotes(), date = day()) {
  const start = addDays(date, -13)
  const errors = sections.map(section => notes.filter(n =>
    n.section === section.id && n.reason && Number.isFinite(n.createdAt) &&
    day(n.createdAt) >= start && day(n.createdAt) <= date
  ).length)
  // 只传分配需要的元数据，题干、答题内容和错因原文留在本机。
  const due = dueNotes(notes, date).map(n => ({
    id: n.id, section: n.section, overdue: n.dueDate < date,
    seconds: estimateSeconds(n)
  }))
  return {
    date, exam: exam(), minutes: profile.minutes, target: profile.target,
    scores: profile.mocks.length ? profile.mocks[0].scores : null,
    errors, due, custom: null, reviewFirst: true
  }
}

function validate(plan, input) {
  const valid = n => Number.isInteger(n) && n >= 0
  if (!plan || plan.minutes !== input.minutes || !Array.isArray(plan.sections) ||
      plan.sections.length !== 3 || !plan.sections.every((s, i) =>
        s && s.id === sections[i].id && valid(s.minutes) && valid(s.reviewMinutes) &&
        valid(s.practiceMinutes) && s.minutes === s.reviewMinutes + s.practiceMinutes &&
        Array.isArray(s.ids) && new Set(s.ids).size === s.ids.length &&
        s.ids.every(id => input.due.some(n => n.id === id && n.section === s.id))
      ) || plan.sections.reduce((sum, s) => sum + s.minutes, 0) !== input.minutes) {
    throw new Error('计划数据或总时长有误，请重试')
  }
  return plan
}

async function requestPlan(input, url = baseUrl) {
  if (!url) return validate(allocate(input), input)
  const response = await new Promise((resolve, reject) => wx.request({
    url: url + '/api/plan', method: 'POST', data: input, timeout: 8000,
    success: resolve, fail: () => reject(new Error('连接计划服务失败，请检查网络后重试'))
  }))
  if (response.statusCode !== 200) throw new Error('计划服务暂不可用，请重试')
  return validate(response.data, input)
}

// 保留已开始时的预算，复习卡与计时状态每次重新比对，避免做完又出现。
function present(input, plan, tasks, events, locked) {
  const rows = plan.sections.map((s, i) => {
    const gap = input.scores && input.target ? Math.max(0, input.target[i] - input.scores[i]) : null
    const weight = (gap || 0) + 2 * Math.min(input.errors[i], 5)
    const task = tasks.find(t => t.section === s.id)
    const ids = s.ids.filter(id => input.due.some(n => n.section === s.id && n.id === id))
    const completed = s.ids.filter(id => events.some(e => e.noteId === id)).length
    const overflow = input.due.filter(n => n.section === s.id && !ids.includes(n.id)).length
    return { ...s, gap, weight, name: sections[i].name, exercise: names[i], ids, completed, overflow,
      practiceDone: !!(task && task.done), started: !!task, errors: input.errors[i] }
  })
  // 每个板块最多有一组复习任务和一项新练习。移除的未做卡不算完成。
  let totalTasks = 0
  let doneTasks = 0
  for (const row of rows) {
    if (row.ids.length || row.completed) {
      totalTasks++
      if (!row.ids.length) doneTasks++
    }
    if (row.practiceMinutes) {
      totalTasks++
      if (row.practiceDone) doneTasks++
    }
  }
  const sum = values => values ? values.reduce((a, b) => a + b, 0) : null
  const scores = sum(input.scores)
  const target = sum(input.target)
  const reviewMinutes = rows.reduce((total, s) => total + s.reviewMinutes, 0)
  const priority = rows.slice().sort((a, b) => b.weight - a.weight)[0]
  let reason = '三项均衡练习，先处理到期笔记。'
  if (priority.weight > 0) {
    const gap = priority.gap === null ? '板块' : '距分项目标差 ' + priority.gap + ' 分，'
    reason = priority.name + gap + '近两周记录错因 ' + priority.errors + ' 条，建议优先练习。'
  }
  if (locked) reason = '今日已开始，保留本轮预算。新资料将用于下一次推荐。'
  return { rows, doneTasks, totalTasks, minutes: plan.minutes, reviewMinutes, practiceMinutes: plan.minutes - reviewMinutes,
    scores, target, reason, locked, mock: !baseUrl,
    gap: target !== null && scores !== null ? target - scores : null }
}

// 设置页和计划页必须使用相同的锁定条件，避免显示两个不同的今日时长。
function planProgress(date = day()) {
  const storageKey = key('plan')
  const previous = wx.getStorageSync(storageKey)
  const tasks = getTasks().filter(t => t.date === date)
  const events = getEvents().filter(e => e.mode === 'scheduled' && e.date === date)
  const saved = previous && previous.date === date && previous.plan
  if (saved && (!Array.isArray(saved.sections) || !previous.input)) {
    throw new Error('本机计划格式异常，请检查存储')
  }
  const locked = !!saved && (tasks.length > 0 || saved.sections.some(s =>
    s.ids.some(id => events.some(e => e.noteId === id))))
  return { locked, tasks, events, previous, saved, storageKey }
}

async function todayPlan(options = {}) {
  const input = buildInput()
  const { locked, tasks, events, previous, saved, storageKey } = planProgress(input.date)
  let plan = saved
  let custom = saved ? previous.custom : null
  let reviewFirst = saved ? previous.reviewFirst : true
  if (options.adjust && locked) throw new Error('已有学习进度，今天沿用原分配')
  if (options.adjust) {
    custom = options.custom
    reviewFirst = options.reviewFirst
  }
  if (!locked) {
    // 手调只对今天生效。当默认总时长变化时重新匹配预算。
    if (custom && custom.reduce((a, b) => a + b, 0) !== input.minutes) custom = null
    input.custom = custom
    input.reviewFirst = reviewFirst
    plan = await requestPlan(input)
    if (exam() !== input.exam || day() !== input.date) throw new Error('考试或日期已变化，请刷新')
    wx.setStorageSync(storageKey, { date: input.date, custom, reviewFirst, plan, input })
  }
  return { ...present(input, plan, tasks, events, locked), custom, reviewFirst, exam: input.exam }
}

module.exports = { buildInput, requestPlan, todayPlan, planProgress }
