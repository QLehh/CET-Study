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

    // 原始笔记数据
    notes: [
      {
        id: 1,
        categoryId: 'mistake',
        title: '阅读 46 · 把举例当成作者观点',
        summary: '错因：只看了例子，忽略段首的观点',
        source: '模拟卷 03',
        level: 1,
        status: '待复习'
      },
      {
        id: 2,
        categoryId: 'vocabulary',
        title: 'account for',
        summary: '占（比例）· Women account for nearly half…',
        source: '语境例句 1 条',
        level: 2,
        status: '今天复习'
      },
      {
        id: 3,
        categoryId: 'listening',
        title: '长对话 · 转折后的立场',
        summary: 'I used to think the course was too demanding…',
        source: '已听 3 遍',
        level: 1,
        status: '待复习'
      },
      {
        id: 4,
        categoryId: 'writing',
        title: '让步与转折 · Admittedly, … yet …',
        summary: '先承认对方的合理之处，再提出自己的观点',
        source: '写作句型',
        level: 3,
        status: '待背诵'
      },
      {
        id: 5,
        categoryId: 'translation',
        title: '非物质文化遗产',
        summary: 'intangible cultural heritage',
        source: '翻译积累',
        level: 2,
        status: '已复习 3 次'
      },
      {
        id: 6,
        categoryId: 'reading',
        title: '用转折词定位作者立场',
        summary: '重点读 but、however、yet 后面的结论',
        source: '仔细阅读',
        level: 2,
        status: '已复习 3 次'
      }
    ],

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
  }
});