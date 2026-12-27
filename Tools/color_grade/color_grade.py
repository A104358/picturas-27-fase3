"""Colour grading image microservice (built-in looks, gamma and .cube LUTs)."""
import datetime
import json

import pytz

import utils.env as env
from utils.color_grading import InvalidGrade, color_grade
from utils.img_handler import Img_Handler
from utils.tool_msg import ToolMSG

CODES = {
    "wrong_procedure": 2200,
    "error_processing": 2201,
    "invalid_grade": 2202,
}
PARAMS = ("look", "intensity", "gamma", "lutPath")


class ColorGrade:
    def __init__(self, tool_msg=None):
        self._img_handler = Img_Handler()
        self._tool_msg = tool_msg or ToolMSG(
            "picturas-color-grade-tool-ms", "color_grade", env.RABBITMQ_HOST,
            env.RABBITMQ_PORT, env.RABBITMQ_USERNAME, env.RABBITMQ_PASSWORD)
        self._counter = 0

    def callback(self, ch, method, properties, body):
        info = json.loads(body.decode())
        msg_id = info["messageId"]
        started = datetime.datetime.fromisoformat(info["timestamp"])
        params = info["parameters"]
        input_path = params["inputImageURI"]
        output_path = params["outputImageURI"]
        resp_msg_id = f"color_grade-{self._counter}-{msg_id}"
        self._counter += 1

        error = None
        if info["procedure"] != "color_grade":
            error = ("wrong_procedure", "The procedure received does not fit into this tool")
        else:
            try:
                img = self._img_handler.get_img(input_path)
                grade = {k: params[k] for k in PARAMS if k in params}
                self._img_handler.store_img(color_grade(img, **grade), output_path)
            except InvalidGrade as e:
                error = ("invalid_grade", str(e))
            except Exception as e:  # noqa: BLE001 - any other failure is reported
                print(f"[color_grade] msg={msg_id} failed: {e}", flush=True)
                error = ("error_processing", "The colour grade could not be applied to this image")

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
    ColorGrade().run()
