// 本地模拟 POST /api/plan。只根据输入计算，不读写笔记或成绩。
const sections = ['listening', 'reading', 'writing']
const limits = [249, 249, 212]
const count = n => Number.isSafeInteger(n) && n >= 0
const triple = a => Array.isArray(a) && a.length === 3 && sections.every((_, i) => count(a[i]))
const sum = a => a.reduce((total, n) => total + n, 0)

function validate(input) {
  const { exam, date, minutes, scores, target, errors, due, custom, reviewFirst } = input
  const time = Date.parse(date + 'T00:00:00Z')
  if (!['cet4', 'cet6'].includes(exam) || !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== date) throw new Error('考试或日期无效')
  if (!count(minutes) || !triple(errors)) throw new Error('可用时间或错因数量无效')
  if (reviewFirst !== undefined && typeof reviewFirst !== 'boolean') throw new Error('复习偏好无效')
  for (const group of [scores, target]) {
    if (group != null && (!triple(group) || group.some((n, i) => n > limits[i]))) {
      throw new Error('分项成绩或目标超出范围')
    }
  }
  if (target && !sum(target)) throw new Error('目标总分不能为零')
  if (custom != null && (!triple(custom) || sum(custom) !== minutes)) {
    throw new Error('手动分配的分钟数应与可用时间一致')
  }
  if (!Array.isArray(due)) throw new Error('缺少到期清单')
  const seen = new Set()
  for (const card of due) {
    if (!card || !(count(card.id) || (typeof card.id === 'string' && card.id.trim())) ||
        seen.has(String(card.id)) || !sections.includes(card.section) ||
        !Number.isFinite(card.seconds) || card.seconds <= 0 || typeof card.overdue !== 'boolean') {
      throw new Error('到期笔记无效或重复')
    }
    seen.add(String(card.id))
  }
}

function distribute(rows, minutes) {
  const tie = (a, b) => b.overdue - a.overdue || b.gap - a.gap || a.index - b.index
  const priority = rows.slice().sort((a, b) => b.weight - a.weight || tie(a, b))
  // 先按优先级给每项保底 5 分钟。小预算分完即止。
  for (const row of priority) {
    row.minutes = Math.min(minutes, 5)
    minutes -= row.minutes
  }
  if (!minutes) return
  priority[0].minutes += minutes % 5
  const blocks = Math.floor(minutes / 5)
  const total = sum(rows.map(row => row.weight))
  let left = blocks
  for (const row of rows) {
    // 份额分母相同，直接比较整数余数，避免浮点误差打破平局。
    const numerator = blocks * (total ? row.weight : 1)
    const denominator = total || rows.length
    const whole = Math.floor(numerator / denominator)
    row.minutes += whole * 5
    left -= whole
    row.remainder = numerator % denominator
  }
  priority.sort((a, b) => b.remainder - a.remainder || tie(a, b))
  for (let i = 0; i < left; i++) priority[i].minutes += 5
}

function allocate(input) {
  validate(input)
  const { minutes, scores, target, errors, due, custom, reviewFirst = true } = input
  const rows = sections.map((id, index) => {
    const gap = scores && target ? Math.max(0, target[index] - scores[index]) : null
    const weight = (gap || 0) + 2 * Math.min(errors[index], 5)
    const cards = due.filter(card => card.section === id)
    const overdue = cards.filter(card => card.overdue).length
    return { id, index, gap, weight, cards, overdue, minutes: custom ? custom[index] : 0 }
  })
  if (!custom) distribute(rows, minutes)
  const result = rows.map(({ id, minutes, cards, weight, gap }) => {
    const budget = reviewFirst ? minutes : Math.floor(minutes / 2)
    const ids = []
    let seconds = 0
    // 到期清单已按优先级排列，只选能完整做完的卡，最后统一向上取整。
    for (const card of cards) {
      if (seconds + card.seconds > budget * 60) continue
      seconds += card.seconds
      ids.push(card.id)
    }
    const reviewMinutes = Math.ceil(seconds / 60)
    return { id, minutes, reviewMinutes, practiceMinutes: minutes - reviewMinutes,
      ids, overflow: cards.length - ids.length, gap, weight }
  })
  return { minutes, sections: result }
}

module.exports = { allocate }
