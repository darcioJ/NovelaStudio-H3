from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from app.comfyui import ComfyUIClient, ComfyUIError


def test_validate_workflow_rejects_missing_required_inputs():
    object_info = {
        "MiniMaxH3MotionContext": {
            "input": {"required": {"geiru_drop": ["FLOAT"], "hold": ["INT"], "sound_release": ["FLOAT"]}}
        }
    }
    workflow = {"1": {"class_type": "MiniMaxH3MotionContext", "inputs": {}}}
    with pytest.raises(ComfyUIError) as exc_info:
        ComfyUIClient.validate_workflow(workflow, object_info)
    msg = str(exc_info.value)
    assert "geiru_drop" in msg
    assert "hold" in msg
    assert "sound_release" in msg


def test_validate_workflow_blocks_concat_node():
    object_info = {"VHS_VideoCombine": {"input": {"required": {}}}}
    workflow = {"1": {"class_type": "VHS_VideoCombine", "inputs": {"concat": True}}}
    with pytest.raises(ComfyUIError, match="ffmpeg"):
        ComfyUIClient.validate_workflow(workflow, object_info)


def test_validate_workflow_blocks_concat_class_name():
    object_info = {"VideoConcatNode": {"input": {"required": {}}}}
    workflow = {"1": {"class_type": "VideoConcatNode", "inputs": {}}}
    with pytest.raises(ComfyUIError, match="ffmpeg"):
        ComfyUIClient.validate_workflow(workflow, object_info)


@pytest.mark.asyncio
async def test_submit_and_wait_frees_vram_on_profile_switch():
    client = ComfyUIClient(base_url="http://127.0.0.1:9999", ws_url="ws://127.0.0.1:9999")
    client._active_profile = "h3_i2v"
    free_mock = AsyncMock()

    class FakeWS:
        def __init__(self):
            self._messages = [
                '{"type": "progress", "data": {"prompt_id": "p1", "value": 5, "max": 10}}',
                '{"type": "executing", "data": {"prompt_id": "p1", "node": null}}',
            ]

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def recv(self):
            return self._messages.pop(0)

    class FakeResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {"prompt_id": "p1"}

    with (
        patch.object(client, "free_memory", free_mock),
        patch.object(client, "_get_json", AsyncMock(return_value={"p1": {"outputs": {}}})),
        patch("app.comfyui.websockets.connect", return_value=FakeWS()),
        patch("app.comfyui.httpx.AsyncClient.post", AsyncMock(return_value=FakeResp())),
    ):
        result = await client.submit_and_wait({"1": {"class_type": "SaveImage", "inputs": {}}}, profile="image_flux")

    assert result["prompt_id"] == "p1"
    free_mock.assert_awaited_once()
    assert client._active_profile == "image_flux"


@pytest.mark.asyncio
async def test_submit_and_wait_oom_calls_free_memory():
    client = ComfyUIClient(base_url="http://127.0.0.1:9999", ws_url="ws://127.0.0.1:9999")
    free_mock = AsyncMock()

    class FakeWS:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def recv(self):
            return '{"type": "execution_error", "data": {"prompt_id": "p2", "exception_message": "CUDA out of memory"}}'

    class FakeResp:
        def raise_for_status(self):
            return None

        def json(self):
            return {"prompt_id": "p2"}

    with (
        patch.object(client, "free_memory", free_mock),
        patch("app.comfyui.websockets.connect", return_value=FakeWS()),
        patch("app.comfyui.httpx.AsyncClient.post", AsyncMock(return_value=FakeResp())),
    ):
        with pytest.raises(ComfyUIError, match="VRAM"):
            await client.submit_and_wait({"1": {"class_type": "SaveImage", "inputs": {}}}, profile="h3_i2v")

    free_mock.assert_awaited_once()


@pytest.mark.asyncio
async def test_submit_and_wait_is_strictly_sequential():
    client = ComfyUIClient(base_url="http://127.0.0.1:9999", ws_url="ws://127.0.0.1:9999")
    active = 0
    max_active = 0

    class FakeWS:
        def __init__(self, idx: int):
            self.idx = idx
            self.sent = False

        async def __aenter__(self):
            nonlocal active, max_active
            active += 1
            max_active = max(max_active, active)
            await asyncio.sleep(0.03)
            return self

        async def __aexit__(self, *args):
            nonlocal active
            active -= 1

        async def recv(self):
            return f'{{"type": "executing", "data": {{"prompt_id": "p{self.idx}", "node": null}}}}'

    counter = 0

    def ws_factory(*args, **kwargs):
        nonlocal counter
        counter += 1
        return FakeWS(counter)

    class FakeResp:
        def __init__(self, idx: int):
            self.idx = idx

        def raise_for_status(self):
            return None

        def json(self):
            return {"prompt_id": f"p{self.idx}"}

    post_counter = 0

    async def fake_post(*args, **kwargs):
        nonlocal post_counter
        post_counter += 1
        return FakeResp(post_counter)

    with (
        patch.object(client, "_get_json", AsyncMock(return_value={})),
        patch("app.comfyui.websockets.connect", side_effect=ws_factory),
        patch("app.comfyui.httpx.AsyncClient.post", side_effect=fake_post),
    ):
        await asyncio.gather(
            client.submit_and_wait({"1": {}}, profile="h3_i2v"),
            client.submit_and_wait({"1": {}}, profile="h3_i2v"),
            client.submit_and_wait({"1": {}}, profile="h3_i2v"),
        )

    assert max_active == 1
