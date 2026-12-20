const { notes: initialNotes } = require('../mock/notes.js')
const { normalize, dueNotes, day, addDays, nextReview } = require('./review')
const { exam, key } = require('./exam')

// “全部”只在列表中使用，不能作为一条笔记的类型
const categories = [
  { id: 'mistake', name: '错题' },
  { id: 'vocabulary', name: '生词' },
  { id: 'listening', name: '听力' },
  { id: 'writing', name: '句型' },
  { id: 'translation', name: '翻译' },
  { id: 'reading', name: '阅读技巧' }
]

const sections = [
  { id: 'listening', name: '听力' },
  { id: 'reading', name: '阅读' },
  { id: 'writing', name: '写译' }
]

// 旧数据没有来源板块，按类型推断。错题和生词允许用户指定板块。
function prepareNote(note) {
  let section = 'reading'
  const type = note.categoryId
  if (type === 'listening') section = 'listening'
  if (type === 'writing' || type === 'translation') section = 'writing'
  if (['mistake', 'vocabulary'].includes(type) && sections.some(item => item.id === note.section)) {
    section = note.section
  }
  const reason = ['mistake', 'listening'].includes(type) ? (note.reason || '') : ''
  const context = type === 'vocabulary' ? note.context || '' : ''
  return normalize({ ...note, section, reason, context })
}

// 读取本地笔记并校验记录格式
function readRows() {
  // 键不存在才用示例数据。已保存的 [] 表示用户清空了笔记。
  const KEY = key('notes')
  if (!wx.getStorageInfoSync().keys.includes(KEY)) {
    return exam() === 'cet6' ? initialNotes.slice() : []
  }
  const notes = wx.getStorageSync(KEY)
  // 避免把损坏的缓存当作空库再写回
  if (!Array.isArray(notes) || !notes.every(note =>
    note && note.id != null && (note.events === undefined || Array.isArray(note.events)) &&
    (note.deletedAt || (typeof note.categoryId === 'string' &&
    typeof note.title === 'string' && typeof note.summary === 'string' &&
    typeof note.source === 'string'))
  )) {
    throw new Error('笔记数据格式异常')
  }
  return notes
}

function getNotes() {
  return readRows().filter(row => !row.deletedAt).map(prepareNote)
}

function getEvents() {
  return readRows().reduce((events, row) => events.concat(row.events || []), [])
}

// 删除后仅留下匿名学习记录和原 ID，供学情汇总。撤销用原记录替换这一行。
function saveNotes(notes, deleted) {
  const ids = new Set(notes.map(note => String(note.id)))
  const archive = readRows().filter(row => row.deletedAt && !ids.has(String(row.id)))
  if (deleted && deleted.events.length) {
    archive.push({ id: deleted.id, deletedAt: Date.now(), events: deleted.events })
  }
  wx.setStorageSync(key('notes'), notes.concat(archive))
}

// 初始化复习状态，将新笔记插到列表首位
function addNote(fields) {
  const notes = getNotes()
  const createdAt = Date.now()
  // 同一毫秒连续写入时，也避免与本地已有 ID 重复
  const prefix = 'local-' + createdAt
  let id = prefix
  let suffix = 1
  const rows = readRows()
  while (rows.some(item => String(item.id) === id)) {
    id = prefix + '-' + suffix
    suffix++
  }
  const note = prepareNote({
    ...fields,
    pendingFirstReview: fields.reviewEnabled === false,
    id,
    createdAt,
    level: 1
  })
  saveNotes([note, ...notes])
  return note
}

// 每次修改都重新找位置，列表筛选后的下标不能用于写回原数组。
function locate(notes, id) {
  const index = notes.findIndex(item => String(item.id) === String(id))
  if (index < 0) throw new Error('笔记不存在')
  return index
}

function updateNote(id, fields) {
  const notes = getNotes()
  const index = locate(notes, id)
  const original = notes[index]
  const { categoryId, title, summary, source, section = original.section,
    reason = original.reason, reviewEnabled = original.reviewEnabled } = fields
  // 只覆盖允许编辑的字段，保留原 ID、创建时间以及全部复习进度。
  const note = prepareNote({ ...original, categoryId, title, summary, source,
    context: fields.context || '', assisted: !!fields.assisted,
    section, reason, reviewEnabled, updatedAt: Date.now() })
  enableFirstReview(note)
  notes[index] = note
  saveNotes(notes)
  return note
}

let removed = null

function deleteNote(id) {
  const notes = getNotes()
  const index = locate(notes, id)
  const [note] = notes.splice(index, 1)
  saveNotes(notes, note)
  removed = { exam: exam(), note, index, until: Date.now() + 5000 }
}

function undoRemaining() {
  if (removed && (removed.exam !== exam() || removed.until <= Date.now())) removed = null
  return removed ? removed.until - Date.now() : 0
}

function restoreNote() {
  if (!undoRemaining()) throw new Error('撤销已过期')
  const notes = getNotes()
  const { note, index } = removed
  if (notes.some(item => String(item.id) === String(note.id))) throw new Error('笔记已存在')
  notes.splice(index, 0, note)
  saveNotes(notes)
  removed = null
}

// 仅收录后首次加入从明天算。已开始分级再暂停的卡沿用原排期。
function enableFirstReview(note) {
  if (note.pendingFirstReview && note.reviewEnabled) {
    note.pendingFirstReview = false
    note.dueDate = addDays(day(), 1)
  }
}

function toggleFavorite(id) {
  const notes = getNotes()
  const note = notes[locate(notes, id)]
  note.favorite = !note.favorite
  saveNotes(notes)
}

function setReviewEnabled(id, enabled) {
  const notes = getNotes()
  const note = notes[locate(notes, id)]
  note.reviewEnabled = enabled
  enableFirstReview(note)
  saveNotes(notes)
}

// 整条笔记与事件一次落盘。失败时不改页面队列，重试仍沿用同一个 operationId。
function submitReview(input, today = day()) {
  const { noteId, scheduleId, operationId, mode, rating, segments = [] } = input
  const notes = getNotes()
  const note = notes[locate(notes, noteId)]
  if (!operationId || !['scheduled', 'practice'].includes(mode)) throw new Error('复习参数缺失')
  const formal = mode === 'scheduled'
  const saved = note.events.find(e => e.operationId === operationId ||
    (formal && e.mode === 'scheduled' && e.scheduleId === scheduleId))
  if (saved) return saved
  if (formal && (scheduleId !== note.scheduleId || !dueNotes([note], today).length)) {
    throw new Error('本期已失效或未到期')
  }
  const next = nextReview(note.level, rating, today)
  const event = {
    operationId, noteId, mode, rating, date: today, categoryId: note.categoryId,
    section: note.section || '', segments, scheduleId: note.scheduleId, dueDate: note.dueDate,
    fromLevel: note.level, toLevel: formal ? next.level : note.level,
    nextDueDate: formal ? next.dueDate : note.dueDate
  }
  if (formal) {
    note.reviewCount++
    if (rating === 'forgot') note.forgotCount++
    note.level = next.level
    note.dueDate = next.dueDate
    note.scheduleId = note.id + ':' + note.reviewCount
  }
  note.events.push(event)
  saveNotes(notes)
  return event
}

module.exports = {
  categories, sections, getNotes, addNote, updateNote, deleteNote, undoRemaining, restoreNote,
  getEvents, submitReview, setReviewEnabled, toggleFavorite
}
