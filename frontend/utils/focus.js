const { key } = require('./exam')

function getTasks() {
  const name = key('focus')
  if (!wx.getStorageInfoSync().keys.includes(name)) return []
  const tasks = wx.getStorageSync(name)
  if (!Array.isArray(tasks) || tasks.some(t => !t || typeof t.date !== 'string' ||
    !['listening', 'reading', 'writing'].includes(t.section) ||
    !Number.isInteger(t.minutes) || t.minutes < 1 || typeof t.done !== 'boolean' ||
    !Array.isArray(t.segments) || t.segments.some(s => !s || !Number.isFinite(s.start) ||
      !Number.isFinite(s.end) || s.end <= s.start))) {
    throw new Error('专注记录格式异常')
  }
  return tasks
}

// 一个考试每天每个板块只有一条任务，暂停和加练都更新同一行。
function saveTask(task) {
  const tasks = getTasks()
  const index = tasks.findIndex(t => t.date === task.date && t.section === task.section)
  if (index < 0) tasks.push(task)
  else tasks[index] = task
  wx.setStorageSync(key('focus'), tasks)
}

function elapsed(task) {
  return task.segments.reduce((ms, part) => ms + (part.end - part.start), 0)
}

module.exports = { getTasks, saveTask, elapsed }
