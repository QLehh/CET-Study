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

module.exports = { categories, getNotes, addNote }
