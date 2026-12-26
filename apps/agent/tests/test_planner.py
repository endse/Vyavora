from __future__ import annotations

from fastapi.testclient import TestClient

from vyavora_agent import planner
from vyavora_agent.main import app

BODY = {
    "messages": [{"role": "user", "content": "aaj ki sale?"}],
    "tools": [{"id": "get_sales_summary", "description": "Sales", "parameters": {"type": "object"}}],
    "today": "2026-01-01",
}


def test_no_model_configured_is_503(monkeypatch) -> None:
    monkeypatch.delenv("LLM_BASE_URL", raising=False)
    assert TestClient(app).post("/internal/v1/step", json=BODY).status_code == 503


def test_tool_call_is_returned_as_a_step(monkeypatch) -> None:
    sent: dict = {}

    def fake(base_url: str, payload: dict) -> dict:
        sent.update(payload)
        call = {"function": {"name": "get_sales_summary", "arguments": "{}"}}
        return {"choices": [{"message": {"tool_calls": [call]}}]}

    monkeypatch.setenv("LLM_BASE_URL", "http://model")
    monkeypatch.setattr(planner, "call_model", fake)
    response = TestClient(app).post("/internal/v1/step", json=BODY)
    assert response.json() == {"type": "tool_call", "toolId": "get_sales_summary", "arguments": {}}
    assert sent["tools"][0]["function"]["name"] == "get_sales_summary"


def test_tool_results_follow_a_matching_call() -> None:
    request = planner.StepRequest(
        messages=[*BODY["messages"], {"role": "tool", "toolId": "get_sales_summary", "content": "{}"}],
        tools=[],
        today="2026-01-01",
    )
    messages = planner.chat_payload(request, "m")["messages"]
    assert messages[-2]["tool_calls"][0]["id"] == messages[-1]["tool_call_id"]


def test_every_tool_the_api_may_offer_is_accepted() -> None:
    planner.StepRequest(messages=BODY["messages"], tools=BODY["tools"] * 80, today="2026-01-01")


def test_malformed_model_output_is_nothing() -> None:
    bad = {"choices": [{"message": {"tool_calls": [{"function": {"name": "x", "arguments": "["}}]}}]}
    assert planner.parse_step(bad) is None
    assert planner.parse_step({}) is None
