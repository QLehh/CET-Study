"""启动方式见 README。默认仅供本机微信开发者工具访问。"""
import logging
import time
from contextlib import asynccontextmanager
from uuid import uuid4

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from . import ai
from .planner import PlanInput, allocate

@asynccontextmanager
async def lifespan(app):
    # 同进程复用连接池和 TLS 上下文，避免每次点击都重新加载证书。
    async with httpx.AsyncClient(timeout=25) as client:
        app.state.client = client
        yield


app = FastAPI(title="拾页英语", version="1.0", lifespan=lifespan)
log = logging.getLogger("uvicorn.error")


@app.middleware("http")
async def trace(request: Request, call_next):
    start = time.monotonic()
    request_id = uuid4().hex
    request.state.operation = "other"
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    log.info("request=%s op=%s status=%d elapsed_ms=%d", request_id, request.state.operation,
             response.status_code, (time.monotonic() - start) * 1000)
    return response


@app.exception_handler(RequestValidationError)
async def input_error(request, exc):
    # 不回显用户原文及完整请求体。
    loc = exc.errors()[0]["loc"]
    field = ".".join(map(str, loc[1:])) or "body"
    return JSONResponse(status_code=422, content={
        "code": "invalid_input", "message": "输入有误，请检查字段和总时长",
        "field": field, "retryable": False,
    })


@app.exception_handler(ai.ModelError)
async def model_error(request, exc):
    return JSONResponse(status_code=exc.status, content={
        "code": exc.code, "message": str(exc), "field": None, "retryable": exc.retryable,
    })


@app.get("/health")
async def health():
    return {"status": "ok", "aiConfigured": ai.configured()}


@app.post("/api/plan")
async def plan(data: PlanInput, request: Request):
    request.state.operation = "plan." + ("manual" if data.custom is not None else data.mode)
    suggestion = await ai.recommend(data, request.app.state.client) if data.mode == "ai" else None
    return allocate(data, suggestion)


@app.post("/api/vocabulary/complete")
async def vocabulary(data: ai.WordInput, request: Request):
    request.state.operation = "vocabulary"
    return await ai.complete(data, request.app.state.client)
