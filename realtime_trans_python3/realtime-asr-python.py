# -*- coding: utf-8 -*-
"""
实时语音翻译
需要安装websocket-client库
使用方式 python realtime_asr.py 16k-0.pcm
"""

import websocket

import threading
import time
import json
import logging

from config import user_config
from config import business_config
logger = logging.getLogger()

"""
1. 连接 ws_app.run_forever()
2. 连接成功后发送数据 on_open()
2.1 发送开始参数帧 send_start_params()
2.2 发送音频数据帧 send_audio()
2.3 库接收识别结果 on_message()
2.4 发送结束帧 send_finish()
3. 关闭连接 on_close()
库的报错 on_error()
"""

# 保存tts音频数据
resp_audio_binary = b''


def send_start_params(ws):
    """
    发送开始帧
    :param ws:
    :return:
    """
    body = json.dumps(business_config.get("start_frame"))
    ws.send(body, websocket.ABNF.OPCODE_TEXT)
    logger.info("send START frame with params:" + body)


def send_audio(ws):
    """
    发送二进制音频数据，注意每个帧之间需要有间隔时间
    :param ws:
    :return:
    """
    audio_file = user_config.get("asr_file")
    chunk_ms = 40  # 每40ms音频打包成一个数据帧
    audio_rate = 16000  # 音频采样率
    chunk_len = int(audio_rate * 2 / 1000 * chunk_ms)
    with open(audio_file, 'rb') as f:
        audio_binary = f.read()

    index = 0
    total = len(audio_binary)
    logger.info("send_audio total={}".format(total))
    while index < total:
        end = index + chunk_len
        if end >= total:
            # 最后一个音频数据帧
            end = total
        body = audio_binary[index:end]
        logger.debug("try to send audio length {}, from bytes [{},{})".format(len(body), index, end))
        ws.send(body, websocket.ABNF.OPCODE_BINARY)
        index = end
        time.sleep(chunk_ms / 1000.0)  # ws.send 也有点耗时，这里没有计算


def send_finish(ws):
    """
    发送结束帧
    :param ws:
    :return:
    """
    body = json.dumps(business_config.get("finish_frame"))
    ws.send(body, websocket.ABNF.OPCODE_TEXT)
    logger.info("send FINISH frame")


def save_tts_audio():
    """
    保存翻译的音频文件
    :return:
    """
    with open("a.pcm", "wb") as fp:
        fp.write(resp_audio_binary)


def on_open(ws):
    """
    连接后发送数据帧
    :param ws:
    :return:
    """
    def run(*args):
        send_start_params(ws)
        send_audio(ws)
        send_finish(ws)

    threading.Thread(target=run).start()


def on_data(ws, *args):
    """
    接收服务端返回的消息
    :param ws:
    :param args: args[0] is content
    :return:
    """
    if isinstance(args[0], bytes):
        global resp_audio_binary
        resp_audio_binary += args[0][1:]
    elif isinstance(args[0], str):
        logger.info("Response: " + args[0])


def on_error(ws, error):
    """
    ws库报错, 比如连接超时
    :param ws:
    :param error:
    :return:
    """
    logger.error("error: " + str(error))


def on_close(ws, close_status_code, close_msg):
    """
    Websocket关闭
    :param close_msg:
    :param close_status_code:
    :param ws:
    :return:
    """
    if len(resp_audio_binary) > 0:
        # save tts audio
        save_tts_audio()
    logger.info("ws close: close_status_code={}, close_msg={}".format(close_status_code, close_msg))


if __name__ == "__main__":
    logging.basicConfig(format='[%(asctime)-15s] [%(funcName)s()][%(levelname)s] %(message)s')
    logger.setLevel(logging.INFO)
    logger.info("begin")
    logger.info("uri is " + business_config.get("asr_url"))

    # websocket.enableTrace(True)
    ws_app = websocket.WebSocketApp(business_config.get("asr_url"),
                                    on_open=on_open,    # 连接建立后的回调
                                    on_data=on_data,    # 接收消息的回调
                                    on_error=on_error,  # 库遇见错误的回调
                                    on_close=on_close)  # 关闭后的回调
    ws_app.run_forever()
