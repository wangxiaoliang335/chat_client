
user_config = {
    "app_id": "",   # 用户的appid
    "app_key": "",  # 用户的appkey
    "asr_file": "./test_1.pcm"   # 进行实时翻译的音频文件
}

# 接口使用详情: https://ai.baidu.com/ai-doc/MT/Sl9p2h5k9
business_config = {
    "asr_url": "wss://aip.baidubce.com/ws/realtime_speech_trans",  # 实时语音翻译服务url
    "start_frame": {  # 开始帧信息, 根据音频情况自行改造填写
        "type": "START",
        "from": "zh",
        "to": "en",
        "sampling_rate": 16000,
        "return_target_tts": True,
        "tts_speaker": "man",
        "app_id": user_config["app_id"],
        "app_key": user_config["app_key"],
    },
    "finish_frame": {   # 结束帧信息
        "type": "FINISH"
    }
}