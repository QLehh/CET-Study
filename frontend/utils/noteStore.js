const { notes: initialNotes } = require('../mock/notes.js')
const KEY = 'shiying.cet6.notes.v1'

// “全部”只在列表中使用，不能作为一条笔记的类型
const categories = [
  { id: 'mistake', name: '错题' },
  { id: 'vocabulary', name: '生词' },
  { id: 'listening', name: '听力' },
  { id: 'writing', name: '句型' },
  { id: 'translation', name: '翻译' },
  { id: 'reading', name: '阅读技巧' }
]

// 读取本地笔记并校验记录格式
function getNotes() {
  // 键不存在才用示例数据。已保存的 [] 表示用户清空了笔记。
  if (!wx.getStorageInfoSync().keys.includes(KEY)) {
    return initialNotes.slice()
  }
  const notes = wx.getStorageSync(KEY)
  // 避免把损坏的缓存当作空库再写回
  if (!Array.isArray(notes) || !notes.every(note =>
    note && note.id != null && typeof note.categoryId === 'string' &&
    typeof note.title === 'string' && typeof note.summary === 'string' &&
    typeof note.source === 'string'
  )) {
    throw new Error('笔记数据格式异常')
  }
  return notes
}

// 初始化复习状态，将新笔记插到列表首位
function addNote(fields) {
  const notes = getNotes()
  const createdAt = Date.now()
  // 同一毫秒连续写入时，也避免与本地已有 ID 重复
  const prefix = 'local-' + createdAt
  let id = prefix
  let suffix = 1
  while (notes.some(item => String(item.id) === id)) {
    id = prefix + '-' + suffix
    suffix++
  }
  const note = {
    ...fields,
    id,
    createdAt,
    level: 1,
    status: '待复习'
  }
  wx.setStorageSync(KEY, [note, ...notes])
  return note
}

// 每次修改都重新找位置，列表筛选后的下标不能用于写回原数组。
function locate(notes, id) {
  const index = notes.findIndex(item => String(item.id) === String(id))
  if (index < 0) throw new Error('笔记不存在')
  return index
}

function updateNote(id, { categoryId, title, summary, source }) {
  const notes = getNotes()
  const index = locate(notes, id)
  // 只覆盖允许编辑的字段，保留原 ID、创建时间以及全部复习进度。
  const note = { ...notes[index], categoryId, title, summary, source, updatedAt: Date.now() }
  notes[index] = note
  wx.setStorageSync(KEY, notes)
  return note
}

let removed = null

function deleteNote(id) {
  const notes = getNotes()
  const index = locate(notes, id)
  const [note] = notes.splice(index, 1)
  wx.setStorageSync(KEY, notes)
  removed = { note, index, until: Date.now() + 5000 }
}

function undoRemaining() {
  if (removed && removed.until <= Date.now()) removed = null
  return removed ? removed.until - Date.now() : 0
}

function restoreNote() {
  if (!undoRemaining()) throw new Error('撤销已过期')
  const notes = getNotes()
  const { note, index } = removed
  if (notes.some(item => String(item.id) === String(note.id))) throw new Error('笔记已存在')
  notes.splice(index, 0, note)
  wx.setStorageSync(KEY, notes)
  removed = null
}

module.exports = { categories, getNotes, addNote, updateNote, deleteNote, undoRemaining, restoreNote }
