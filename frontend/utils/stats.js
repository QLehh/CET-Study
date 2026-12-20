const { day, addDays, dueNotes } = require('./review')
const sections = ['listening', 'reading', 'writing']
const minutes = ms => Math.floor(ms / 60000)
const percent = (n, total) => Math.round(100 * n / total) + '%'

// 计时器和复习卡都只保存前台有效时段。重叠的部分归先开始的板块。
function studyTime(records, today) {
  const parts = []
  for (const record of records) {
    const index = sections.indexOf(record.section)
    for (const part of record.segments || []) {
      if (Number.isFinite(part.start) && Number.isFinite(part.end) && part.end > part.start) {
        parts.push({ ...part, index })
      }
    }
  }
  parts.sort((a, b) => a.start - b.start)
  const time = new Map()
  let covered = -Infinity
  for (const part of parts) {
    let start = Math.max(part.start, covered)
    covered = Math.max(covered, part.end)
    while (start < part.end) {
      const date = day(start)
      if (date > today) break
      const midnight = Date.parse(addDays(date, 1) + 'T00:00:00+08:00')
      const end = Math.min(part.end, midnight)
      const row = time.get(date) || { total: 0, sections: [0, 0, 0] }
      row.total += end - start
      if (part.index >= 0) row.sections[part.index] += end - start
      time.set(date, row)
      start = end
    }
  }
  return time
}

function calculate(notes, events, tasks, today = day()) {
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay()
  const monday = addDays(today, -((weekday + 6) % 7))
  const since = addDays(today, -13)
  const recent = date => date >= since && date <= today
  const time = studyTime(events.concat(tasks), today)
  const studied = date => time.has(date) && time.get(date).total >= 60000
  let streak = 0
  let cursor = studied(today) ? today : addDays(today, -1)
  while (studied(cursor)) {
    streak++
    cursor = addDays(cursor, -1)
  }

  // 复习率按原到期日归属，完成数按实际自评日归属。已删除笔记的历史仍在 events 里。
  const active = notes.filter(n => !n.deletedAt)
  const due = dueNotes(active, today)
  const scheduled = new Set(due.filter(n => recent(n.dueDate)).map(n => n.scheduleId))
  const done = new Set()
  const reviewed = new Map()
  let completed = 0
  for (const e of events) {
    if (e.mode !== 'scheduled' || e.date > today || done.has(e.scheduleId)) continue
    done.add(e.scheduleId)
    reviewed.set(e.date, (reviewed.get(e.date) || 0) + 1)
    if (recent(e.dueDate)) {
      scheduled.add(e.scheduleId)
      completed++
    }
  }

  const created = new Map()
  const groups = new Map()
  let weekNew = 0
  for (const note of active) {
    if (!Number.isFinite(note.createdAt)) continue
    const date = day(note.createdAt)
    if (date > today) continue
    if (date >= monday) weekNew++
    const link = { id: note.id, title: note.title }
    if (!created.has(date)) created.set(date, [])
    created.get(date).push(link)
    const reason = (note.reason || '').trim()
    if (recent(date) && reason && ['mistake', 'listening'].includes(note.categoryId)) {
      if (!groups.has(reason)) groups.set(reason, new Map())
      groups.get(reason).set(String(note.id), link)
    }
  }
  const reasons = Array.from(groups, ([name, items]) => ({
    name, count: items.size, notes: Array.from(items.values())
  })).sort((a, b) => b.count - a.count)

  const calendar = Array.from({ length: 28 }, (_, i) => {
    const date = addDays(monday, i - 21)
    const row = time.get(date) || { total: 0, sections: [0, 0, 0] }
    const value = minutes(row.total)
    return {
      date, label: Number(date.slice(-2)), future: date > today,
      minutes: value, sections: row.sections.map(minutes),
      elapsed: row.total, sectionTimes: row.sections,
      heat: [1, 25, 35, 45].filter(limit => value >= limit).length,
      reviewed: reviewed.get(date) || 0, notes: created.get(date) || []
    }
  })
  const enabled = active.filter(n => n.reviewEnabled !== false && n.title.trim() && n.summary.trim())
  const mastered = enabled.filter(n => n.level === 4 || n.level === 5)
  return {
    totalMinutes: minutes(Array.from(time.values()).reduce((sum, item) => sum + item.total, 0)),
    total: active.length, weekNew, mastery: enabled.length ? percent(mastered.length, enabled.length) : '—',
    due: due.length, todayDone: reviewed.get(today) || 0,
    todayMinutes: minutes(time.has(today) ? time.get(today).total : 0),
    days: Array.from(time.keys()).filter(studied).length, streak,
    rate: scheduled.size ? percent(completed, scheduled.size) : '暂无到期',
    scheduled: scheduled.size, completed, calendar, reasons
  }
}

module.exports = { calculate }
