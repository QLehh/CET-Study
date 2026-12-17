// 导入公共模拟数据
const { notes } = require('../../mock/notes.js');

Page({
  data: {
    // 分类数据
    categories: [
      { id: 'all', name: '全部', count: 6 },
      { id: 'mistake', name: '错题', count: 1 },
      { id: 'vocabulary', name: '生词', count: 1 },
      { id: 'listening', name: '听力', count: 1 },
      { id: 'writing', name: '句型', count: 1 },
      { id: 'translation', name: '翻译', count: 1 },
      { id: 'reading', name: '技巧', count: 1 }
    ],

    // 从公共模块导入的原始数据
    notes: notes,

    // 页面状态
    keyword: '',
    activeCategory: 'all',

    // 派生数据
    filteredNotes: []
  },

  // 页面首次加载，初始化笔记列表
  onLoad() {
    this.applyFilters();
  },

  // 搜索框输入事件
  onSearchInput(e) {
    this.setData({
      keyword: e.detail.value
    });

    this.applyFilters();
  },

  // 分类点击事件
  onCategoryTap(e) {
    this.setData({
      activeCategory: e.currentTarget.dataset.id
    });

    this.applyFilters();
  },

  // 清空搜索关键词
  clearSearch() {
    this.setData({
      keyword: ''
    });

    this.applyFilters();
  },

  // 统一处理搜索与分类筛选
  applyFilters() {
    const { notes, keyword, activeCategory } = this.data;

    // 忽略关键词首尾空格及大小写
    const key = keyword.trim().toLowerCase();

    const filteredNotes = notes.filter(note => {
      // 分类条件
      const matchCategory =
        activeCategory === 'all' ||
        note.categoryId === activeCategory;

      // 关键词条件
      const matchKeyword =
        note.title.toLowerCase().includes(key) ||
        note.summary.toLowerCase().includes(key) ||
        note.source.toLowerCase().includes(key);

      // 同时满足两个条件
      return matchCategory && matchKeyword;
    });

    this.setData({ filteredNotes });
  },

  // 点击笔记，跳转详情页
  openNote(e) {
    const id = e.currentTarget.dataset.id;

    wx.navigateTo({
      url: `/pages/note-detail/note-detail?id=${id}`
    });
  }
});