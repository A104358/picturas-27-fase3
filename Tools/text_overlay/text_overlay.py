"""Text overlay image microservice (titles and captions)."""
import datetime
import json

import pytz

import utils.env as env
from utils.text_overlay import InvalidText, text_overlay
from utils.img_handler import Img_Handler
from utils.tool_msg import ToolMSG

CODES = {
    "wrong_procedure": 2300,
    "error_processing": 2301,
    "invalid_text": 2302,
}


class TextOverlay:
    def __init__(self, tool_msg=None):
        self._img_handler = Img_Handler()
        self._tool_msg = tool_msg or ToolMSG(
            "picturas-text-overlay-tool-ms", "text_overlay", env.RABBITMQ_HOST,
            env.RABBITMQ_PORT, env.RABBITMQ_USERNAME, env.RABBITMQ_PASSWORD)
        self._counter = 0

    def callback(self, ch, method, properties, body):
        info = json.loads(body.decode())
        msg_id = info["messageId"]
        started = datetime.datetime.fromisoformat(info["timestamp"])
        params = info["parameters"]
        input_path = params["inputImageURI"]
        output_path = params["outputImageURI"]
        resp_msg_id = f"text_overlay-{self._counter}-{msg_id}"
        self._counter += 1

        error = None
        if info["procedure"] != "text_overlay":
            error = ("wrong_procedure", "The procedure received does not fit into this tool")
        else:
            try:
                img = self._img_handler.get_img(input_path)
                self._img_handler.store_img(text_overlay(img, params.get("blocks")), output_path)
            except InvalidText as e:
                error = ("invalid_text", str(e))
            except Exception as e:  # noqa: BLE001 - any other failure is reported
                print(f"[text_overlay] msg={msg_id} failed: {e}", flush=True)
                error = ("error_processing", "The text could not be drawn on this image")

        now = datetime.datetime.now(pytz.utc)
        elapsed = (now - started).total_seconds() * 1000
        if error:
            self._tool_msg.send_error(msg_id, resp_msg_id, now.isoformat(), elapsed,
                                      CODES[error[0]], error[1], input_path)
        else:
            self._tool_msg.send_msg(msg_id, resp_msg_id, now.isoformat(), "success",
                                    elapsed, output_path)

    def run(self):
        self._tool_msg.read_msg(self.callback)


if __name__ == "__main__":
    TextOverlay().run()
