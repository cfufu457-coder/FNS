"""Private FNS+FLS host regression: the board thumbnail uses stored FLS pixels.

Build the composed host with `cargo build --features private-fls --example ipc_smoke`.
Run: python3 tests/fls_preview_contract.py /path/to/target/debug/examples/ipc_smoke
Exercises the real Rust FLS module and the portable workspace storage. The
browser test is responsible for dialog opening, closing and focus behavior.
"""

import argparse
import base64
from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory


@contextmanager
def bridge(executable, workspace):
    with subprocess.Popen(
        [str(executable.resolve()), str(workspace)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8"
    ) as process:
        count = 0

        def call(command, data=None):
            nonlocal count
            count += 1
            process.stdin.write(json.dumps({"id": count, "cmd": command, "data": data}) + "\n")
            process.stdin.flush()
            frame = json.loads(process.stdout.readline())
            reply = re.fullmatch(
                r"window\.__fnsReply\?\.\((\d+),(true|false),JSON\.parse\((.*)\)\);",
                frame["js"], re.DOTALL,
            )
            assert reply and int(reply[1]) == count, frame
            value = json.loads(json.loads(reply[3]))
            assert reply[2] == "true", (command, value)
            return value

        try:
            yield call
        finally:
            process.stdin.close()
            assert process.wait(timeout=10) == 0


BOARD_ID = "preview-board"


def canvas(call, op, **args):
    return call("canvas", {"op": op, "boardId": BOARD_ID, **args})


def open_board(call, board=None):
    board = board or {}
    return canvas(
        call, "open", modules=board.get("modules", []),
        moduleLinks=board.get("moduleLinks", []), assets=board.get("moduleAssets", {}),
    )


def verify_preview(result, preview):
    assert result["modules"][0]["id"] == "drawing"
    assert result["modules"][0]["mode"] == "Minimized"
    assert result["modules"][0]["state"]["preview_asset_id"] == preview
    desc = result["views"][0]["view"]
    assert desc and desc["component"] == "fls_editor", desc
    assert desc["props"]["preview_asset_id"] == preview
    assert result["moduleLinks"] == [{
        "from": {"module_id": "drawing", "port_key": "image_out"},
        "to": {"module_id": "recipient", "port_key": "image_in"},
    }]


def exercise(executable, first, second):
    with bridge(executable, first) as call:
        call("load")
        kinds = call("canvas", {"op": "catalog"})["kinds"]
        assert any(row["kind"] == "fls_editor" for row in kinds), "build the private-fls feature"
        open_board(call)
        for id, x in [("drawing", 8000), ("recipient", 8800)]:
            reply = canvas(call, "create", id=id, kind="fls_editor", pos={"x": x, "y": 8000})
        assert reply["modules"][0]["state"]["preview_asset_id"] is None

        for phase, x, y in [("down", 10, 10), ("up", 100, 100)]:
            reply = canvas(
                call, "pointer", id="drawing", phase=phase, pointerId=1, space="raster",
                points=[{"x": x, "y": y, "pressure": 1}],
            )
        preview = reply["modules"][0]["state"]["preview_asset_id"]
        assert re.fullmatch(r"fls_[a-f0-9]{64}", preview), preview
        assert reply["assets"][preview] == "fns-png:" + preview
        asset_bank = reply["assets"]

        canvas(call, "link", **{
            "from": {"module_id": "drawing", "port_key": "image_out"},
            "to": {"module_id": "recipient", "port_key": "image_in"},
        })
        legacy = canvas(call, "action", id="drawing", action="minimize")
        verify_preview(legacy, preview)
        read_only = canvas(call, "snapshot")
        assert read_only["committed"] is False
        assert read_only["modules"] == legacy["modules"]
        assert set(read_only["assetIds"]) == set(asset_bank)

        board = {
            "id": BOARD_ID, "name": "Preview", "x": 20, "y": 40, "notes": [], "links": [],
            "modules": legacy["modules"], "moduleLinks": legacy["moduleLinks"],
            "moduleAssets": asset_bank,
        }
        call("save", {"boards": [board], "boardLinks": [], "settings": {"lang": "ru"}})
        saved = json.loads((first / "workspace.json").read_text(encoding="utf-8"))

    # Workspace is portable: PNG bytes on disk match the content-addressed ID.
    stored = saved["boards"][0]["moduleAssets"][preview]
    prefix = "data:image/png;base64,"
    assert stored.startswith(prefix)
    png = base64.b64decode(stored[len(prefix):], validate=True)
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    assert preview == "fls_" + hashlib.sha256(png).hexdigest()

    with bridge(executable, second) as call:
        call("load")
        call("save", saved)
        restored = call("load")["boards"][0]
        assert restored["moduleAssets"][preview] == "fns-png:" + preview
        reply = open_board(call, restored)
        verify_preview(reply, preview)
        assert reply["modules"] == legacy["modules"]
        assert set(reply["assetIds"]) == set(asset_bank)
        resumed = canvas(call, "command", id="drawing", name="publish")
        assert len(resumed["modules"][1]["state"]["layers"]) == 2

    print("PASS: binary preview, legacy minimized editor, identity, port link, fresh Rust restore")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipc", type=Path)
    args = parser.parse_args()
    with TemporaryDirectory(prefix="fns-fls-preview-") as directory:
        root = Path(directory)
        first, second = root / "before", root / "after"
        first.mkdir()
        second.mkdir()
        exercise(args.ipc, first, second)
