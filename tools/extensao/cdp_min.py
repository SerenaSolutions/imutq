"""Minimal CDP client for driving the IMUT-Q extension inside Microsoft Edge."""
import asyncio, hashlib, json, urllib.request
import websockets


def extension_id(path: str) -> str:
    """Chromium derives an unpacked extension id from the sha256 of its absolute path."""
    h = hashlib.sha256(path.encode()).hexdigest()[:32]
    return "".join(chr(ord("a") + int(c, 16)) for c in h)


class CDP:
    def __init__(self, ws_url):
        self.ws_url = ws_url
        self._id = 0

    async def __aenter__(self):
        self.ws = await websockets.connect(self.ws_url, max_size=200 * 1024 * 1024)
        return self

    async def __aexit__(self, *a):
        await self.ws.close()

    async def send(self, method, params=None, session=None):
        self._id += 1
        msg = {"id": self._id, "method": method, "params": params or {}}
        if session:
            msg["sessionId"] = session
        await self.ws.send(json.dumps(msg))
        while True:
            data = json.loads(await self.ws.recv())
            if data.get("id") == self._id:
                if "error" in data:
                    raise RuntimeError(f"{method}: {data['error']}")
                return data.get("result", {})

    async def evaluate(self, expression, session=None, await_promise=True):
        r = await self.send("Runtime.evaluate", {
            "expression": expression,
            "returnByValue": True,
            "awaitPromise": await_promise,
            "userGesture": True,
        }, session=session)
        res = r.get("result", {})
        if r.get("exceptionDetails"):
            return {"__exception": r["exceptionDetails"].get("text") or str(r["exceptionDetails"])[:300]}
        return res.get("value")


def http_json(path):
    with urllib.request.urlopen(f"http://127.0.0.1:9222{path}", timeout=10) as r:
        return json.load(r)
