"""
File: websocket_stream.py

Purpose:
    Browser camera WebSocket stream handler.

Flow:

    Browser Camera
          |
       WebSocket   (packet = [4-byte frame ID][JPEG bytes])
          |
    WebSocketStream  (latest-frame-wins queue, maxsize=1)
          |
    main.py detection pipeline

    Detection Result (includes frame_id)
          |
       WebSocket
          |
       Browser

Port:
    8001
"""

import asyncio
import websockets
import cv2
import numpy as np
import threading
import queue
import time
import json


class WebSocketStream:

    def __init__(self):

        # Incoming camera frames: only the NEWEST frame is kept
        # so the detector never works on stale frames.
        self.frame_queue = queue.Queue(
            maxsize=1
        )

        # Outgoing detection results
        self.result_queue = queue.Queue()

        self.websocket = None

        # ID of the frame most recently returned by read()
        self.current_frame_id = 0

        # Used only if an old client sends raw JPEG (no frame ID)
        self._fallback_frame_id = 0

        self.running = False

        self.server_thread = None

    # ==========================================================
    # RECEIVE CAMERA FRAMES FROM BROWSER
    # ==========================================================

    async def handler(
        self,
        websocket
    ):

        print(
            "Browser camera connected"
        )

        self.websocket = websocket

        # Fresh connection: drop anything left from a previous one
        self._fallback_frame_id = 0

        while not self.frame_queue.empty():
            try:
                self.frame_queue.get_nowait()
            except queue.Empty:
                break

        sender_task = asyncio.create_task(
            self.send_results()
        )

        try:

            async for data in websocket:

                # Only binary messages are frames
                if not isinstance(
                    data,
                    (bytes, bytearray)
                ):
                    continue

                # ------------------------------------------------
                # Extract frame ID from first 4 bytes
                # ------------------------------------------------

                if len(data) < 5:
                    continue

                if data[0] == 0xFF and data[1] == 0xD8:

                    # Old client: raw JPEG starting with the
                    # JPEG SOI marker. Assign our own ID.
                    self._fallback_frame_id += 1

                    frame_id = self._fallback_frame_id

                    jpeg_data = data

                else:

                    frame_id = int.from_bytes(
                        data[:4],
                        byteorder="big",
                        signed=False
                    )

                    jpeg_data = data[4:]

                jpg = np.frombuffer(
                    jpeg_data,
                    dtype=np.uint8
                )

                frame = cv2.imdecode(
                    jpg,
                    cv2.IMREAD_COLOR
                )

                if frame is None:
                    continue

                # ------------------------------------------------
                # Latest frame wins: discard the waiting frame
                # ------------------------------------------------

                if self.frame_queue.full():

                    try:
                        self.frame_queue.get_nowait()
                    except queue.Empty:
                        pass

                try:

                    self.frame_queue.put_nowait(
                        (
                            frame_id,
                            frame
                        )
                    )

                except queue.Full:

                    # Extremely unlikely race; newest frame will
                    # simply replace this one on the next message.
                    pass

        except Exception as e:

            print(
                "Browser websocket error:",
                e
            )

        finally:

            sender_task.cancel()

            self.websocket = None

            print(
                "Browser camera disconnected"
            )

    # ==========================================================
    # SEND DETECTION RESULTS TO BROWSER
    # ==========================================================

    async def send_results(self):

        while True:

            try:

                result = await asyncio.to_thread(
                    self.result_queue.get
                )

                if self.websocket:

                    await self.websocket.send(
                        json.dumps(
                            result
                        )
                    )

            except asyncio.CancelledError:

                break

            except Exception as e:

                print(
                    "Result sending error:",
                    e
                )

    # ==========================================================
    # WEBSOCKET SERVER
    # ==========================================================

    async def websocket_server(self):

        print(
            "Drowsiness WebSocket running on 8001"
        )

        async with websockets.serve(
            self.handler,
            "0.0.0.0",
            8001
        ):

            self.running = True

            await asyncio.Future()

    # ==========================================================
    # START SERVER
    # ==========================================================

    def start(self):

        if self.running:
            return

        def run_server():

            try:

                asyncio.run(
                    self.websocket_server()
                )

            except Exception as e:

                print(
                    "WebSocket startup error:",
                    e
                )

        self.server_thread = threading.Thread(
            target=run_server,
            daemon=True
        )

        self.server_thread.start()

        time.sleep(1)

    # ==========================================================
    # READ FRAME (same interface as VideoStream / VideoCapture)
    # ==========================================================

    def read(self):

        try:

            frame_id, frame = self.frame_queue.get(
                timeout=0.05
            )

            self.current_frame_id = frame_id

            return True, frame

        except queue.Empty:

            return False, None

    # ==========================================================
    # SEND RESULT FROM main.py
    # ==========================================================

    def send_detection_result(
        self,
        result
    ):

        try:

            self.result_queue.put(
                result
            )

        except Exception as e:

            print(
                "Queue result error:",
                e
            )

    # ==========================================================
    # STOP
    # ==========================================================

    def stop(self):

        self.running = False

        print(
            "WebSocket stopped"
        )
