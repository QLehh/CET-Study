const test = require('node:test')
const assert = require('node:assert/strict')
const { allocate } = require('../frontend/mock/plan')

const base = {
  date: '2026-12-04', exam: 'cet6', minutes: 45, scores: null, target: null,
  errors: [0, 0, 0], due: [], custom: null, reviewFirst: true
}
const plan = patch => allocate({ ...base, ...patch }).sections
const times = patch => plan(patch).map(row => row.minutes)
const cards = (section, lengths) => lengths.map((seconds, i) => ({
  section, seconds, id: section + i, overdue: false
}))

test('T11 设计样例的 12 张卡共复习 20 分钟，新练习 25 分钟', () => {
  const due = [
    ...cards('listening', [150, 150, 150, 150]),
    ...cards('reading', [90, 90, 30, 30, 30, 30]),
    ...cards('writing', [180, 120])
  ]
  const rows = plan({ scores: [138, 162, 162], target: [165, 176, 179], errors: [4, 3, 0], due })
  assert.deepEqual(rows.map(r => r.weight), [35, 20, 17])
  assert.deepEqual(rows.map(r => r.minutes), [20, 15, 10])
  assert.deepEqual(rows.map(r => r.reviewMinutes), [10, 5, 5])
  assert.deepEqual(rows.map(r => r.practiceMinutes), [10, 10, 5])
  assert.deepEqual(rows.flatMap(r => r.ids), due.map(card => card.id))
})

test('T11 无成绩等分，错误次数封顶，分差不为负，余量平手先比较逾期数再比分差', () => {
  assert.deepEqual(times({}), [15, 15, 15])
  assert.ok(plan({}).every(row => row.gap === null))
  assert.equal(plan({ errors: [9, 0, 0] })[0].weight, 10)
  const patch = { minutes: 20, target: [140, 142, 130], scores: [140, 140, 140], errors: [1, 0, 1] }
  assert.deepEqual(plan(patch).map(r => r.gap), [0, 2, 0])
  assert.deepEqual(times(patch), [5, 10, 5])
  const due = [{ id: 1, section: 'writing', seconds: 120, overdue: true }]
  assert.deepEqual(times({ ...patch, due }), [5, 5, 10])
})

test('T11 零、小额和非整块预算均守恒，最高权重优先取零头', () => {
  const errors = [0, 2, 1]
  assert.deepEqual(times({ errors, minutes: 0 }), [0, 0, 0])
  assert.deepEqual(times({ errors, minutes: 7 }), [0, 5, 2])
  assert.deepEqual(times({ errors, minutes: 17 }), [5, 7, 5])
  for (let minutes = 0; minutes <= 120; minutes++) {
    const result = times({ errors, minutes })
    assert.equal(result.reduce((a, b) => a + b), minutes)
    assert.ok(result.every(m => Number.isInteger(m) && m >= 0))
  }
})

test('T11 手调时按整卡筛选，不优先复习时最多占用一半的整分钟', () => {
  const due = cards('listening', [150, 150, 90, 30])
  const patch = { due, custom: [5, 10, 30] }
  const full = plan(patch)[0]
  assert.deepEqual(full.ids, ['listening0', 'listening1'])
  assert.equal(full.overflow, 2)
  const half = plan({ ...patch, reviewFirst: false })[0]
  assert.deepEqual(half.ids, ['listening2', 'listening3'])
  assert.equal(half.reviewMinutes, 2)
  const tiny = plan({ due, custom: [0, 15, 30] })[0]
  assert.equal(tiny.overflow, 4)
  assert.equal(tiny.reviewMinutes, 0)
})

test('T11/E03 拒绝非法分数、预算、日期、重复笔记和未分配完的计划', () => {
  const [card] = cards('reading', [90])
  for (const patch of [
    { exam: 'cet8' }, { date: '2026-02-29' }, { scores: [249, 249, 213] }, { scores: [4, '', 0] },
    { target: [0, 0, 0] }, { errors: [1, -1, 0] }, { minutes: 1.5 }, { custom: [15, 15, 10] },
    { custom: [0, -1, 46] }, { due: [card, card] }, { due: [{ ...card, seconds: 0 }] }
  ]) assert.throws(() => plan(patch))
})
