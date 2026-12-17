const notes = [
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
];

// 向其他模块导出笔记数据
module.exports = {
  notes
};