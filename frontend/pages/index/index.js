const { getNotes } = require('../../utils/noteStore')
const { dueNotes } = require('../../utils/review')

Page({
  data: {
    // 备考信息
    dateText: '12月4日 · 周五',
    examName: '六级备考',
    remainingDays: 8,

    // 今日学习任务
    reviewCount: 0,
    reviewDetail: '',
    practiceCount: 3,
    practiceDetail: '听力 · 阅读 · 翻译',

    // 快捷录入入口
    captureActions: [
      { id: 'audio', icon: '♫', title: '导入音频' },
      { id: 'manual', icon: '✎', title: '手动记一条' }
    ],

    // 学习计划
    plan: {
      practiceMinutes: 25,
      reviewMinutes: 20,
      reason: '听力还差27分，今天先练转折后的关键信息。'
    },

    streakDays: 6
  },
  onShow() {
    try {
      const due = dueNotes(getNotes())
      this.setData({ reviewCount: due.length, reviewDetail: '按到期日与遗忘次数排序' })
    } catch (err) {
      wx.showToast({ title: '读取失败，请到知识库重试', icon: 'none' })
    }
  },

  openEntry(e) {
    const action = e.currentTarget.dataset.action
  
    // 已存在的 TabBar 页面
    const tabRoutes = {
      plan: '/pages/plan/plan',
      practice: '/pages/plan/plan',
      stats: '/pages/analysis/analysis'
    }
  
    if (tabRoutes[action]) {
      wx.switchTab({
        url: tabRoutes[action],
        fail: (err) => {
          console.error(err)
          wx.showToast({
            title: '页面跳转失败',
            icon: 'none'
          })
        }
      })
      return
    }
  
    if (action === 'profile' || action === 'exam') {
      const query = action === 'exam' ? '?tab=goal' : ''
      wx.navigateTo({ url: '/pages/profile/profile' + query })
      return
    }

    if (action === 'review') {
      wx.navigateTo({ url: '/pages/review/review' })
      return
    }

    if (action === 'manual') {
      wx.navigateTo({ url: '/pages/note-edit/note-edit' })
      return
    }

    // 尚未实现的功能入口
    const names = {
      photo: '拍照整理',
      audio: '导入音频',
      capture: '全部录入方式',
      reminder: '复习提醒'
    }
  
    wx.showToast({
      title: (names[action] || '该功能') + '待开发',
      icon: 'none'
    })
  }


})
