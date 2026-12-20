const { key } = require('./exam')
const { day } = require('./review')

const subjects = ['听力', '阅读', '写译']
const limits = [249, 249, 212]
const durations = [30, 45, 60, 90]
const sum = values => values.reduce((total, value) => total + value, 0)

function checkScores(values) {
  // 先检查原始文本再转成数值，避免把空白当成 0、把小数截断成整数。
  if (!Array.isArray(values) || values.length !== 3) throw new Error('请填写三项分数')
  const errors = subjects.map((subject, i) => {
    const text = String(values[i] ?? '').trim()
    if (!text) return '请填写' + subject + '成绩'
    if (!/^\d{1,3}$/.test(text) || Number(text) > limits[i]) {
      return subject + '应为 0–' + limits[i] + ' 的整数'
    }
    return ''
  })
  const scores = errors.some(Boolean) ? null : values.map(Number)
  return { errors, scores, total: scores ? sum(scores) : null }
}

// 直接调整总分时，先把超出上限的分项固定，再按剩余比例分配整数余分。
function splitTarget(total, previous) {
  if (!Number.isInteger(total) || total < 1 || total > 710) throw new Error('目标总分应为 1–710 的整数')
  const result = [0, 0, 0]
  let active = [0, 1, 2]
  let remaining = total
  while (remaining > 0) {
    const weights = previous && sum(active.map(i => previous[i])) > 0 ? previous : limits
    const weight = sum(active.map(i => weights[i]))
    const shares = weights.map(value => value * remaining / weight)
    const full = active.filter(i => shares[i] > limits[i])
    if (full.length) {
      full.forEach(i => { result[i] = limits[i] })
      remaining -= sum(full.map(i => limits[i]))
      active = active.filter(i => !full.includes(i))
      continue
    }
    active.forEach(i => { result[i] = Math.floor(shares[i]) })
    const remainder = i => shares[i] - result[i]
    active.sort((a, b) => remainder(b) - remainder(a) || a - b)
    active.slice(0, total - sum(result)).forEach(i => { result[i]++ })
    break
  }
  return result
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const ms = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(ms) && day(ms) === value
}

function getProfile() {
  const storageKey = key('profile')
  if (!wx.getStorageInfoSync().keys.includes(storageKey)) {
    return { minutes: 45, examDate: '', target: null, mocks: [] }
  }
  const data = wx.getStorageSync(storageKey)
  const validScores = scores => Array.isArray(scores) && scores.length === 3 &&
    scores.every((score, i) => Number.isInteger(score) && score >= 0 && score <= limits[i])
  if (!data || !durations.includes(data.minutes) ||
      (data.examDate !== '' && !validDate(data.examDate)) ||
      (data.target !== null && (!validScores(data.target) || !sum(data.target))) ||
      (data.nextMinutes !== undefined && (!durations.includes(data.nextMinutes) || !validDate(data.changeAfter))) ||
      !Array.isArray(data.mocks) || !data.mocks.every(item => item && item.id &&
        typeof item.name === 'string' && validDate(item.date) && validScores(item.scores))) {
    throw new Error('本机备考档案格式异常，已停止写入')
  }
  // “从明天起”保留今天的预算。跨日只在读取时生效，不必依赖后台计时器。
  if (data.nextMinutes && data.changeAfter < day()) {
    data.minutes = data.nextMinutes
    delete data.nextMinutes
    delete data.changeAfter
  }
  data.mocks.sort((a, b) => b.date.localeCompare(a.date) ||
    b.createdAt - a.createdAt || b.id.localeCompare(a.id))
  return data
}

function saveGoal({ minutes, examDate, target }, tomorrow = false) {
  const data = getProfile()
  if (!durations.includes(minutes)) throw new Error('请选择每日可用时间')
  if (examDate !== '' && (!validDate(examDate) || examDate < day())) throw new Error('请选择今天或以后的考试日期')
  if (target !== null && !checkScores(target).total) throw new Error('请检查三项目标，目标总分不能为 0')
  data.examDate = examDate
  data.target = target === null ? null : target.map(Number)
  if (tomorrow && minutes !== data.minutes) {
    data.nextMinutes = minutes
    data.changeAfter = day()
  } else {
    data.minutes = minutes
    delete data.nextMinutes
    delete data.changeAfter
  }
  wx.setStorageSync(key('profile'), data)
}

function saveMock({ id, date, name, scores }) {
  const data = getProfile()
  if (!validDate(date) || date > day()) throw new Error('请选择今天或以前的模考日期')
  if (!name.trim() || Array.from(name.trim()).length > 80) throw new Error('请输入 1–80 字的试卷名')
  const valid = checkScores(scores)
  if (!valid.scores) throw new Error(valid.errors.find(Boolean))
  let item = data.mocks.find(mock => mock.id === id)
  if (id && !item) throw new Error('原模考已删除，请重新录入')
  if (!item) {
    const createdAt = Date.now()
    let index = 0
    do { id = 'mock-' + createdAt + '-' + index++ } while (data.mocks.some(mock => mock.id === id))
    item = { id, createdAt }
    data.mocks.push(item)
  }
  Object.assign(item, { date, name: name.trim(), scores: valid.scores })
  wx.setStorageSync(key('profile'), data)
}

function deleteMock(id) {
  const data = getProfile()
  data.mocks = data.mocks.filter(mock => mock.id !== id)
  wx.setStorageSync(key('profile'), data)
}

module.exports = { subjects, limits, durations, sum, checkScores, splitTarget, getProfile, saveGoal, saveMock, deleteMock }
