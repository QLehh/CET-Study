"""独立运行，覆盖模型配置并使用内存 HTTP 替身。"""
import json
import os
import unittest
from contextlib import contextmanager
from unittest.mock import Mock, patch

import httpx

from backend.main import app

PLAN = dict(date="2026-12-20", exam="cet6", minutes=45, target=[165, 176, 179],
            scores=[138, 162, 162], errors=[4, 3, 0], due=[])
WORD = dict(term="account for", context="Online sales account for 30% of revenue.")
ANSWER = dict(meaning="占……比例", example="Buses account for half of all trips.", translation="公交占一半。")
IDEA = dict(minutes=[25, 10, 10], reason="听力差 27 分", exercises=["听写", "定位", "仿写"])


class ApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.upstream = Mock(side_effect=AssertionError("不能发出真实模型请求"))
        app.state.client = httpx.AsyncClient(transport=httpx.MockTransport(self.upstream))
        self.addAsyncCleanup(app.state.client.aclose)
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)
        self.enterContext(patch.dict(os.environ, AI_BASE_URL="https://model.invalid/v1/",
                                     AI_API_KEY="unit-test", AI_MODEL="unit-model"))

    async def post(self, data, status=200, path="/api/plan"):
        response = await self.client.post(path, json=data)
        self.assertEqual(response.status_code, status, response.text)
        self.assertEqual(len(response.headers["X-Request-ID"]), 32)
        body = response.json()
        if status != 200:
            self.assertEqual(set(body), {"code", "message", "field", "retryable"})
            self.assertNotIn("unit-test", response.text)
            self.assertNotIn(WORD["context"], response.text)
        return body

    async def word(self, data=WORD, status=200):
        return await self.post(data, status, "/api/vocabulary/complete")

    @contextmanager
    def model(self, result=None, status=200, timeout=False):
        def handler(request):
            self.assertEqual(str(request.url), os.environ["AI_BASE_URL"].rstrip("/") + "/chat/completions")
            self.assertEqual(request.headers["authorization"], "Bearer unit-test")
            body = json.loads(request.content)
            self.assertEqual(body["model"], os.environ["AI_MODEL"])
            self.body = body
            self.fields = json.loads(body["messages"][1]["content"])
            if timeout:
                raise httpx.ReadTimeout("unit-test")
            text = result if isinstance(result, str) else json.dumps(result)
            return httpx.Response(status, json={"choices": [{"message": {"content": text}}]})

        # 仅拦截上游 HTTP 传输，保留请求生成、响应解析和校验。
        previous = self.upstream.side_effect
        self.upstream.side_effect = handler
        try:
            yield
        finally:
            self.upstream.side_effect = previous

    async def test_rule_and_manual_do_not_call_model(self):
        with self.model():
            result = await self.post(PLAN)
            self.assertEqual(result["source"], "rule")
            self.assertEqual([r["minutes"] for r in result["sections"]], [20, 15, 10])
            self.assertEqual([r["weight"] for r in result["sections"]], [35, 20, 17])
            manual = await self.post(dict(PLAN, custom=[15, 20, 10]))
            self.assertEqual(manual["source"], "manual")
            self.assertNotIn("reason", manual)
            self.upstream.assert_not_called()

    async def test_invalid_inputs(self):
        card = dict(section="reading", id=1, seconds=30, overdue=False)
        for changes in [dict(minutes=True), dict(minutes=-1), dict(scores=[1, 2, 213]),
                        dict(target=[0, 0, 0]), dict(date="2026-02-29"), dict(errors=[1, 2]),
                        dict(custom=[15, 15, 10]), dict(custom=[15, 15, 15], mode="ai"),
                        dict(due=[card, dict(card, id="1")]), dict(due=[dict(card, seconds=0)]),
                        dict(reviewFirst="true"), dict(exam="cet8"), dict(mode="bad")]:
            with self.subTest(changes=changes):
                await self.post(dict(PLAN, **changes), 422)
        for changes in [dict(term="  "), dict(term="a"*81), dict(context="字"*1001), dict(notes="private")]:
            await self.word(dict(WORD, **changes), 422)

    async def test_missing_configuration(self):
        with patch.dict(os.environ, AI_API_KEY=""):
            self.assertFalse((await self.client.get("/health")).json()["aiConfigured"])
            self.assertEqual((await self.word(status=503))["code"], "not_configured")
            await self.post(dict(PLAN, mode="ai"), 503)
            await self.post(PLAN)

    async def test_deepseek_json_mode(self):
        with patch.dict(os.environ, AI_BASE_URL="https://api.deepseek.com", AI_MODEL="deepseek-flash"):
            for answer, invoke in [(ANSWER, self.word), (IDEA, lambda: self.post(dict(PLAN, mode="ai")))]:
                with self.model(answer):
                    await invoke()
                    self.assertEqual(self.body["thinking"], {"type": "disabled"})
                    self.assertEqual(self.body["response_format"], {"type": "json_object"})
                    self.assertFalse(self.body["stream"])
                    self.assertLessEqual(self.body["max_tokens"], 1024)

    async def test_word(self):
        with self.model(ANSWER):
            self.assertEqual(await self.word(), dict(ANSWER, source="ai"))
            self.assertEqual(self.fields, WORD)
            self.assertNotIn("thinking", self.body)
            await self.word({"term": "  fine  "})
            self.assertEqual(self.fields, {"term": "fine", "context": ""})

    async def test_aggregate_only_and_select_cards_locally(self):
        due = [dict(section="reading", id="private-id-" + str(i), seconds=s, overdue=True)
               for i, s in enumerate([360, 90, 30])]
        with self.model(IDEA):
            result = await self.post(dict(PLAN, mode="ai", due=due, reviewFirst=False))
            self.assertNotIn("private-id", str(self.fields))
            self.assertEqual(self.fields["due"][1], {"count": 3, "seconds": 480})
            self.assertEqual(result["source"], "ai")
            row = result["sections"][1]
            self.assertEqual(row["ids"], ["private-id-1", "private-id-2"])
            self.assertEqual((row["reviewMinutes"], row["practiceMinutes"], row["overflow"]), (2, 8, 1))
            self.assertEqual(row["exercise"], "定位")

    async def test_no_extra_practice(self):
        with self.model(dict(IDEA, minutes=[45, 0, 0])):
            plan = await self.post(dict(PLAN, mode="ai"))
            self.assertEqual(plan["sections"][1]["exercise"], "")

    async def test_reject_bad_output(self):
        for answer in ["not JSON", {}, dict(ANSWER, translation=" "), dict(ANSWER, example=1)]:
            with self.model(answer):
                await self.word(status=502)
        for answer in [dict(IDEA, minutes=[20, 10, 10]), dict(IDEA, minutes=[46, -1, 0]),
                       dict(IDEA, minutes=[True, 34, 10]), dict(IDEA, exercises=["x"]),
                       dict(IDEA, reason=" "), dict(IDEA, ids=[1])]:
            with self.model(answer):
                await self.post(dict(PLAN, mode="ai"), 502)

    async def test_model_errors(self):
        with self.model(timeout=True):
            await self.word(status=504)
        for status, code in [(401, "model_auth"), (402, "model_balance"), (429, "model_busy"), (500, "model_unavailable")]:
            with self.model(status=status):
                result = await self.post(dict(PLAN, mode="ai"), 503)
                self.assertEqual(result["code"], code)
