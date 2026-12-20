const { exam, key } = require('./exam')
const { day, addDays, dueNotes, estimateSeconds } = require('./review')
const { sections, getNotes, getEvents } = require('./noteStore')
const { getProfile } = require('./profile')
const { getTasks } = require('./focus')
const { allocate } = require('../mock/plan')

const { config, post, hasText } = require('./api')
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

async function requestPlan(input, url = config.baseUrl) {
  const ai = input.mode === 'ai'
  const source = ai ? 'ai' : input.custom ? 'manual' : 'rule'
  if (!url && !ai) return validate({ ...allocate(input), source, local: true }, input)
  const plan = validate(await post('/api/plan', { mode: 'rule', ...input }, url), input)
  if (plan.source !== source && (ai || plan.source || input.mode)) throw new Error('计划来源有误')
  if (ai && (!hasText(plan.reason) || !plan.sections.every(s => !s.practiceMinutes || hasText(s.exercise)))) {
    throw new Error('推荐理由或练习说明不完整')
  }
  for (const [i, row] of plan.sections.entries()) {
    const seconds = row.ids.reduce((sum, id) => sum + input.due.find(n => n.id === id).seconds, 0)
    if (Math.ceil(seconds / 60) !== row.reviewMinutes ||
        (input.reviewFirst === false && row.reviewMinutes > Math.floor(row.minutes / 2)) ||
        (input.custom && row.minutes !== input.custom[i])) {
      throw new Error('计划复习时长或分配有误')
    }
  }
  return plan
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
    return { ...s, gap, weight, name: sections[i].name, exercise: plan.source === 'ai' ? s.exercise : names[i],
      score: input.scores ? input.scores[i] : '—', target: input.target ? input.target[i] : '—', ids, completed, overflow,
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
  if (plan.source === 'manual') reason = '按你的时间分配安排到期复习和新练习。'
  if (plan.source === 'ai') reason = plan.reason
  if (locked) reason = '今日计划已开始，新时长明天生效。' + (plan.source === 'ai' ? plan.reason : '')
  return { rows, doneTasks, totalTasks, minutes: plan.minutes, reviewMinutes, practiceMinutes: plan.minutes - reviewMinutes,
    scores, target, reason, locked, mock: !!plan.local, source: plan.source || 'rule',
    progress: target && scores ? Math.min(100, scores / target * 100) : 0,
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

// 用考试、日期、资料和已保存版本约束预览及写入，防止迟到响应覆盖开练进度。
function snapshot() {
  const input = buildInput()
  const state = planProgress(input.date)
  const version = JSON.stringify([input, state.previous && state.previous.revision, state.locked])
  return { input, state, version }
}

function isCurrent(version) {
  try { return snapshot().version === version }
  catch (err) { return false }
}

function pausedSection(rows) {
  return rows.findIndex(row => {
    if (!row.ids.length) return false
    const session = wx.getStorageSync(key('session') + '.' + row.id)
    return session && Array.isArray(session.queue) && session.queue.some(card => card && row.ids.includes(card.id))
  })
}

function checkVersion(version) {
  const current = snapshot()
  if (current.version !== version || current.state.locked) throw new Error('计划已变化，请重新查看')
  return current
}

function commit(input, plan, version) {
  const { state } = checkVersion(version)
  const revision = ((state.previous && state.previous.revision) || 0) + 1
  const reference = plan.source === 'ai' ? plan.sections.map(s => s.minutes) :
    state.saved && state.previous.reference || null
  wx.setStorageSync(state.storageKey, { input, plan, date: input.date, revision, reference,
    custom: input.custom, reviewFirst: input.reviewFirst })
}

async function recommend(version) {
  const { input, state } = checkVersion(version)
  const plan = await requestPlan({ ...input, mode: 'ai', reviewFirst: state.previous.reviewFirst })
  checkVersion(version)
  return { plan, version, rows: plan.sections.map((row, i) => ({
    ...row, name: sections[i].name, delta: row.minutes - state.saved.sections[i].minutes
  })) }
}

function adopt(candidate) {
  const { input, state } = checkVersion(candidate.version)
  input.reviewFirst = state.previous.reviewFirst
  commit(input, candidate.plan, candidate.version)
}

// 成绩先独立保存。用户可在查看新分钟数后决定是否替换今天的任务。
function scorePreview() {
  const { input, state, version } = snapshot()
  if (state.locked || !state.saved || state.previous.input.minutes !== input.minutes) return null
  const plan = { ...allocate(input), source: 'rule', local: true }
  const changes = plan.sections.map((row, i) =>
    sections[i].name + ' ' + state.saved.sections[i].minutes + ' → ' + row.minutes + ' 分钟')
  return { version, input, plan, changes: changes.join('\n') }
}

function applyScore(preview, replace) {
  if (!preview) return
  const { input, plan, version } = preview
  if (replace) return commit(input, plan, version)
  const { state } = checkVersion(version)
  wx.setStorageSync(state.storageKey, { ...state.previous, retainedScores: input.scores,
    revision: (state.previous.revision || 0) + 1 })
}

async function todayPlan(options = {}) {
  const { input, state, version } = snapshot()
  const { locked, tasks, events, previous, saved } = state
  let plan = saved
  let custom = saved ? previous.custom : null
  let reviewFirst = saved ? previous.reviewFirst : true
  if (options.adjust) {
    if (locked) throw new Error('已有学习进度，今天沿用原分配')
    if (options.version && options.version !== version) throw new Error('计划已变化，请重新查看')
    custom = options.custom
    reviewFirst = options.reviewFirst
  }
  if (!locked) {
    if (custom && custom.reduce((a, b) => a + b, 0) !== input.minutes) custom = null
    input.custom = custom
    input.reviewFirst = reviewFirst
    const basis = saved && previous.retainedScores
      ? { ...previous.input, scores: previous.retainedScores } : saved && previous.input
    // 旧版计划没有联机标识。只允许主动重连，绝不因此替换已采纳的 AI 计划。
    const retryOffline = options.reconnect && saved && saved.source !== 'ai' && !saved.remote
    if (options.adjust || retryOffline || !saved || JSON.stringify(input) !== JSON.stringify(basis)) {
      try {
        plan = await requestPlan({ ...input, mode: 'rule' })
        if (config.baseUrl) plan = { ...plan, remote: true }
      } catch (err) {
        if (!config.baseUrl) throw err
        plan = { ...allocate(input), source: custom ? 'manual' : 'rule', offline: true,
          offlineMessage: err.message || '计划服务暂不可用' }
      }
      // 首页与计划页可能同时请求同一份规则，只让最先返回的结果落盘。
      if (!options.adjust && !isCurrent(version)) {
        const latest = snapshot()
        if (latest.input.exam === input.exam && latest.input.date === input.date && latest.state.saved) {
          if (latest.state.previous.revision !== (previous && previous.revision)) return todayPlan()
        }
      }
      commit(input, plan, version)
    }
  }
  const current = snapshot()
  return { ...present(input, plan, tasks, events, locked), custom, reviewFirst, exam: input.exam,
    version: current.version, reference: current.state.previous.reference || null, offline: !!plan.offline,
    reconnect: !!config.baseUrl && !locked && plan.source !== 'ai' && !plan.remote,
    offlineMessage: plan.offlineMessage || '' }
}

module.exports = { isCurrent, pausedSection, scorePreview, applyScore, buildInput, requestPlan, todayPlan, planProgress, recommend, adopt }
