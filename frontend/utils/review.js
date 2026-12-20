// 用固定的 UTC+8 划分自然日，手机所在时区不会改变排期。
const DAY = 86400000
const intervals = [0, 1, 3, 7, 14, 30]

function day(ms = Date.now()) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 10)
}

function addDays(date, n) {
  return new Date(Date.parse(date + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10)
}

function nextReview(level, rating, today = day()) {
  if (!Number.isInteger(level) || level < 1 || level > 5) throw new Error('等级无效')
  if (rating === 'forgot') level = 1
  else if (rating === 'remembered') level = Math.min(level + 1, 5)
  else if (rating !== 'fuzzy') throw new Error('请选择自评')
  return { level, dueDate: addDays(today, intervals[level]) }
}

function normalize(note, today = day()) {
  const level = Number.isInteger(note.level) && intervals[note.level] ? note.level : 1
  const reviewEnabled = note.reviewEnabled !== false
  const reviewCount = note.reviewCount || 0
  const events = note.events || []
  // 有收录时间的旧笔记按次日排期。无日期的原示例可直接体验，不补造过去的自评。
  const dueDate = note.dueDate || (Number.isFinite(note.createdAt) ? addDays(day(note.createdAt), 1) : today)
  const scheduleId = note.scheduleId || note.id + ':' + reviewCount
  const status = !reviewEnabled ? '已暂停' : dueDate < today ? '已逾期'
    : dueDate === today ? '今天复习' : dueDate + ' 复习'
  return { ...note, level, reviewEnabled, reviewCount, events, dueDate, scheduleId,
    forgotCount: note.forgotCount || 0, status }
}

function dueNotes(notes, today = day()) {
  return notes.map(note => normalize(note, today)).filter(note =>
    !note.deletedAt && note.reviewEnabled && note.title.trim() && note.summary.trim() &&
    note.dueDate <= today && !note.events.some(e => e.mode === 'scheduled' && e.scheduleId === note.scheduleId)
  ).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.forgotCount - a.forgotCount ||
    String(a.id).localeCompare(String(b.id)))
}

// 只在同一优先级内轮换类型，不能把更早到期的卡挪到新卡之后。
function mixQueue(sorted) {
  const queue = []
  const rest = sorted.slice()
  while (rest.length) {
    const first = rest[0]
    const last = queue[queue.length - 1]
    const index = last ? rest.findIndex(note => note.dueDate === first.dueDate &&
      note.forgotCount === first.forgotCount && note.categoryId !== last.categoryId) : 0
    queue.push(rest.splice(Math.max(index, 0), 1)[0])
  }
  return queue
}

const estimates = { listening: 150, mistake: 90, writing: 180, translation: 120 }

function estimateSeconds(note) {
  return estimates[note.categoryId] || 30
}

// 与计划保持一致，每个板块先累加秒数，再各自向上取整。
function estimateMinutes(notes) {
  const totals = new Map()
  for (const note of notes) {
    totals.set(note.section, (totals.get(note.section) || 0) + estimateSeconds(note))
  }
  return Array.from(totals.values()).reduce((sum, seconds) => sum + Math.ceil(seconds / 60), 0)
}

// 会话是可重建的临时数据。校验不通过就回到清单，已落盘的正式自评仍然有效。
function validSession(value) {
  const validSegments = parts => Array.isArray(parts) && parts.every(part =>
    part && Number.isFinite(part.start) && Number.isFinite(part.end) && part.end >= part.start)
  return !!value && typeof value.practice === 'boolean' &&
    Number.isInteger(value.skips) && value.skips >= 0 &&
    Array.isArray(value.results) && value.results.every(e =>
      e && e.noteId != null && validSegments(e.segments)) &&
    Array.isArray(value.queue) && value.queue.length > 0 && value.queue.every(card =>
      card && card.id != null && card.scheduleId && card.operationId &&
      typeof card.answer === 'string' && typeof card.revealed === 'boolean' && validSegments(card.segments))
}

module.exports = { day, addDays, intervals, nextReview, normalize, dueNotes, mixQueue, validSession, estimateSeconds, estimateMinutes }
