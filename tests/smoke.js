// 需先启动 FastAPI。默认只测规则与手调，显式 --ai 才请求模型。
const assert = require('node:assert/strict')
const { allocate } = require('../frontend/mock/plan')
const api = require('../frontend/utils/api')
const { requestPlan } = require('../frontend/utils/plan')
const base = { date: '2026-12-20', exam: 'cet6', minutes: 45, target: [165, 176, 179],
  scores: [138, 162, 162], errors: [4, 3, 0], due: [], custom: null, reviewFirst: true }
const sections = ['listening', 'reading', 'writing']
global.wx = {
  async request({ url, method, data, timeout, success, fail }) {
    try {
      const res = await fetch(url, { method, body: JSON.stringify(data),
        headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(timeout) })
      assert.ok(res.headers.get('x-request-id'))
      success({ statusCode: res.status, data: await res.json() })
    } catch (err) { fail({ errMsg: err.message }) }
  }
}

async function compare(input) {
  const plan = await requestPlan(input)
  assert.deepEqual(plan, { ...allocate(input), source: input.custom ? 'manual' : 'rule' })
  return plan.sections.map(s => s.minutes)
}

async function main() {
  const health = await (await fetch(api.config.baseUrl + '/health')).json()
  assert.equal(health.status, 'ok')
  assert.deepEqual(await compare(base), [20, 15, 10])
  const due = Array.from({ length: 24 }, (_, i) => ({
    id: i % 2 ? i : 'local-' + i, section: sections[i % 3],
    seconds: [150, 90, 180, 120, 30][i % 5], overdue: i < 10
  }))
  for (let minutes = 0; minutes <= 120; minutes++) {
    const input = { ...base, due, minutes, reviewFirst: minutes % 2 === 0,
      errors: [minutes % 8, minutes % 3, 0], scores: minutes % 4 ? base.scores : null }
    await compare(input)
    await compare({ ...input, custom: [0, Math.floor(minutes / 2), Math.ceil(minutes / 2)] })
  }
  console.log('243 组 HTTP 计划与本地算法一致，基准 20 / 15 / 10。')
  if (!process.argv.includes('--ai')) return
  assert.ok(health.aiConfigured, '请填写 backend/.env 后重启服务')
  for (const context of ['Online sales account for 30% of revenue.', 'How do you account for the difference?', '']) {
    console.log(context || '无语境', await api.complete('account for', context))
  }
  for (const fields of [{}, { scores: [162, 138, 162], errors: [0, 4, 0] }, { scores: null }]) {
    const plan = await requestPlan({ ...base, ...fields, mode: 'ai' })
    console.log(plan.reason, plan.sections.map(row => [row.minutes, row.exercise]))
  }
  console.log('模型响应结构已通过校验，请逐条复核词义、译文和推荐依据。')
}
main().catch(err => { console.error(err.message); process.exitCode = 1 })
