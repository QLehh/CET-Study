// 原句可能已随候选一起写入正文。旧笔记和手填笔记保留原来的换行。
function answerOf(note) {
  if (!note || !note.context) return note ? note.summary : ''
  const original = '\n' + note.context + '\n'
  return ('\n' + note.summary + '\n').replace(original, '\n').trim() || note.summary
}
// 仅从最终正文拆出完整的三行候选，其他手填/校对格式按原文展示。
function wordView(note) {
  if (!note || note.categoryId !== 'vocabulary') return null
  const context = note.context || ''
  const at = context.toLowerCase().indexOf(note.title.toLowerCase())
  const parts = at < 0 ? [context, '', ''] :
    [context.slice(0, at), context.slice(at, at + note.title.length), context.slice(at + note.title.length)]
  const lines = answerOf(note).split('\n')
  return { parts, lines: note.assisted && lines.length === 3 && lines.every(line => line.trim()) ? lines : null }
}
module.exports = { answerOf, wordView }
