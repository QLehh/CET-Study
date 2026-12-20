const { answerOf, wordView } = require('../../utils/word')
const store = require('../../utils/noteStore')
const { day, dueNotes, mixQueue, nextReview, validSession, estimateMinutes } = require('../../utils/review')

const { key } = require('../../utils/exam')
const prompts = {
  mistake: '重新作答，想一想判断依据。',
  vocabulary: '回忆它在语境中的含义。',
  listening: '回想关键表达，试着写下听辨要点。',
  reading: '遇到这个题型，你会怎么定位？',
  writing: '根据意图，默写对应句型。',
  translation: '试着口译或写下自己的译文。'
}
const ratings = [['forgot', '忘了'], ['fuzzy', '有点模糊'], ['remembered', '记得']]
const seconds = segments => segments.reduce((sum, s) => sum + (s.end - s.start), 0) / 1000

function formatClock(value) {
  const n = Math.floor(value)
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
}

Page({
  data: { intervals: [1,3,7,14,30], rules: false, stage: 'list', loadError: false, error: '', count: 0, saving: false, groups: [] },

  onLoad(options) {
    this.options = options
    if (options.rules) this.setData({ rules: true })
    // 单卡和板块任务不覆盖首页未完成的混合复习。
    this.key = key('session') + (options.id ? '.note.' + options.id : options.section ? '.' + options.section : '')
  },

  onShow() {
    this.retryLoad()
  },

  retryLoad() {
    try {
      this.setData({ loadError: false, error: '' })
      this.notes = store.getNotes()
      this.due = dueNotes(this.notes)
      if (this.session) return this.present()
      if (this.data.stage === 'summary') return
      const { id, section, ids, extra } = this.options
      const saved = wx.getStorageSync(this.key)
      this.saved = validSession(saved) ? saved : null
      if (saved && !this.saved) this.setData({ error: '上次进度不完整，请重新开始，已保存的自评仍保留' })
      if (id) {
        const note = this.notes.find(item => String(item.id) === String(id))
        if (!note) return this.setData({ stage: 'list', error: '这条笔记已删除', groups: [], count: 0 })
        const practice = extra === '1' || !this.due.some(item => item.id === note.id)
        if (this.saved && this.saved.practice === practice && this.saved.queue.length && this.saved.queue[0].scheduleId === note.scheduleId) {
          return this.resume()
        }
        return this.begin([note], practice)
      }
      if (section) {
        const allowed = ids ? ids.split(',') : null
        this.due = this.due.filter(n => n.section === section && (!allowed || allowed.includes(String(n.id))))
      }
      this.renderList()
      if (this.options.resume === '1' && this.data.resumeCount) this.resume()
    } catch (err) {
      this.setData({ loadError: true })
    }
  },

  hideRules() { this.setData({ rules: false }) },
  rules() { this.setData({ rules: !this.data.rules }) },
  home() { wx.switchTab({ url: '/pages/index/index' }) },
  activity() {
    require('../../utils/routes').activity = true
    wx.switchTab({ url: '/pages/analysis/analysis' })
  },

  nextDate() {
    return this.notes.filter(n => n.reviewEnabled && n.dueDate > day()).map(n => n.dueDate).sort()[0] || ''
  },

  renderList() {
    const groups = store.categories.map(type => ({
      ...type, count: this.due.filter(n => n.categoryId === type.id).length
    })).filter(type => type.count)
    const minutes = estimateMinutes(this.due)
    const resumeCount = this.saved ? this.saved.queue.filter(q =>
      this.due.some(n => n.scheduleId === q.scheduleId)).length : 0
    this.setData({ stage: 'list', groups, count: this.due.length, minutes, nextDate: this.nextDate(), resumeCount })
  },

  start(e) {
    if (this.session || !this.due.length) return
    const type = e.currentTarget.dataset.id
    const selected = type ? this.due.filter(n => n.categoryId === type) : mixQueue(this.due)
    if (this.data.resumeCount) {
      wx.showModal({
        title: '开始新一轮？', content: '本轮会替换上次未提交的回答，已完成的记录保留。',
        success: res => { if (res.confirm) this.begin(selected, false) }
      })
    } else this.begin(selected, false)
  },

  begin(notes, practice) {
    const run = Date.now() + '-' + Math.random().toString(36).slice(2)
    this.session = {
      practice, results: [], skips: 0,
      queue: notes.map((note, i) => ({
        id: note.id, scheduleId: note.scheduleId, operationId: run + '-' + i,
        answer: '', revealed: false, segments: []
      }))
    }
    this.present()
  },

  resume() {
    this.session = this.saved
    this.present()
  },

  // 回来后按原排期对账。上一笔已落盘但游标未写回时也不会再出题。
  present() {
    const s = this.session
    if (wx.pageScrollTo) wx.pageScrollTo({ scrollTop: 0, duration: 0 })
    s.queue = s.queue.filter(card => {
      const note = this.notes.find(n => n.id === card.id)
      if (!note) return false
      const saved = note.events.find(e => e.operationId === card.operationId)
      if (saved) s.results.push({ ...saved, title: note.title })
      return !saved && (s.practice || this.due.some(n => n.scheduleId === card.scheduleId))
    })
    if (!s.queue.length) return this.finish()
    this.persist()
    if (s.skips >= s.queue.length) {
      this.theme(false)
      this.setData({ stage: 'paused', saving: false })
      return
    }
    const card = s.queue[0]
    const note = this.notes.find(n => n.id === card.id)
    const type = store.categories.find(t => t.id === note.categoryId)
    const choices = ratings.map(([id, label]) => ({
      id, label, date: s.practice ? '排期不变' : nextReview(note.level, id).dueDate.slice(5).replace('-', '/') + ' 复习'
    }))
    this.setData({
      stage: 'card', reference: answerOf(note), word: wordView(note), current: { ...note, events: [] }, practice: s.practice,
      position: s.results.length + 1, total: s.results.length + s.queue.length,
      typeName: type ? type.name : '笔记', prompt: prompts[note.categoryId] || '回忆笔记内容',
      token: card.operationId, answer: card.answer, revealed: card.revealed, saving: false,
      choices, clock: formatClock(seconds(card.segments))
    })
    this.theme(true)
    this.startClock()
  },

  theme(night) {
    if (wx.setNavigationBarColor) wx.setNavigationBarColor({
      backgroundColor: night ? '#111b32' : '#f8f6f0', frontColor: night ? '#ffffff' : '#000000'
    })
    wx.setNavigationBarTitle({ title: night ? this.data.typeName + (this.data.practice ? '加练' : '复习') : '今日复习' })
  },

  typeAnswer(e) {
    this.session.queue[0].answer = e.detail.value
    this.setData({ answer: e.detail.value })
  },

  reveal() {
    if (this.data.stage !== 'card') return
    this.session.queue[0].revealed = true
    this.setData({ revealed: true })
    this.persist()
  },

  rate(e) {
    const { id, token } = e.currentTarget.dataset
    const card = this.session && this.session.queue[0]
    // 除按钮锁外还核对卡片令牌，迟到的点击不能落到下一张。
    if (!card || !card.revealed || token !== card.operationId || this.data.saving) return
    this.setData({ saving: true, error: '' })
    this.pauseClock()
    let result
    try {
      result = store.submitReview({
        noteId: card.id, scheduleId: card.scheduleId, operationId: card.operationId,
        mode: this.session.practice ? 'practice' : 'scheduled', rating: id, segments: card.segments
      })
    } catch (err) {
      this.setData({ saving: false, error: '自评未保存，请检查存储后重试' })
      this.startClock()
      return
    }
    this.session.results.push({ ...result, title: this.data.current.title })
    this.session.queue.shift()
    this.session.skips = 0
    this.retryLoad()
  },

  skip() {
    if (this.data.stage !== 'card' || this.data.saving) return
    this.pauseClock()
    const s = this.session
    s.queue.push(s.queue.shift())
    s.skips++
    this.present()
  },

  retrySkipped() {
    this.session.skips = 0
    this.present()
  },

  finish() {
    this.theme(false)
    const { results, practice } = this.session
    this.session = null
    try { wx.removeStorageSync(this.key) } catch (err) {
      this.setData({ error: '清理进度失败，重进时会校对已保存记录' })
    }
    const weak = results.filter(r => r.rating === 'forgot').map(r => ({ ...r, id: r.noteId }))
    this.setData({
      stage: 'summary', saving: false, practice, done: results.length, weak,
      remembered: results.filter(r => r.rating === 'remembered').length,
      fuzzy: results.filter(r => r.rating === 'fuzzy').length, forgot: weak.length,
      clock: formatClock(results.reduce((sum, r) => sum + seconds(r.segments), 0)),
      nextDate: this.nextDate(), remaining: this.due.length
    })
  },

  startClock() {
    if (this.timer) return
    this.startedAt = Date.now()
    const elapsed = seconds(this.session.queue[0].segments)
    this.timer = setInterval(() => {
      this.setData({ clock: formatClock(elapsed + (Date.now() - this.startedAt) / 1000) })
    }, 1000)
  },

  pauseClock() {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
    const end = Date.now()
    if (end > this.startedAt) this.session.queue[0].segments.push({ start: this.startedAt, end })
  },

  persist() {
    if (!this.session) return
    try { wx.setStorageSync(this.key, this.session) } catch (err) {
      this.setData({ error: '本轮进度暂未保存，请检查存储空间' })
      return false
    }
    return true
  },

  onHide() { this.pauseClock(); this.persist() },
  onUnload() { this.onHide() },
  leave() {
    this.pauseClock()
    if (this.persist()) this.back()
    else if (this.data.stage === 'card') this.startClock()
  },
  detail() {
    wx.navigateTo({ url: '/pages/note-detail/note-detail?fromReview=1&id=' + this.data.current.id })
  },
  extra(e) {
    wx.navigateTo({ url: '/pages/review/review?extra=1&id=' + e.currentTarget.dataset.id })
  },
  showList() {
    this.options = {}
    this.key = key('session')
    this.setData({ stage: 'list' })
    this.retryLoad()
  },
  library() { wx.switchTab({ url: '/pages/library/library' }) },
  back() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/index/index' }) }) }
})
