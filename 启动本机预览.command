#!/bin/zsh
cd -- "${0:A:h}" || exit 1
python3 - <<'PY'
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from subprocess import Popen

url = "http://127.0.0.1:8789/"
handler = partial(SimpleHTTPRequestHandler, directory=".")
try:
    with ThreadingHTTPServer(("127.0.0.1", 8789), handler) as server:
        print(f"水豚噜噜审车预览 {url}\n按 Control+C 关闭预览。", flush=True)
        Popen(["open", url])
        server.serve_forever()
except KeyboardInterrupt:
    pass
except OSError as error:
    print(f"无法启动水豚噜噜审车预览，端口 8789 可能已在使用。\n{error}", flush=True)
    input("按回车关闭。")
PY
