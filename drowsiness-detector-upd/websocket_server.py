import asyncio
import websockets
import cv2
import numpy as np
import json


async def process_camera(websocket):

    print("Browser connected")


    try:

        async for message in websocket:


            # Receive JPEG bytes

            jpg_bytes = np.frombuffer(
                message,
                dtype=np.uint8
            )


            frame = cv2.imdecode(
                jpg_bytes,
                cv2.IMREAD_COLOR
            )


            if frame is None:

                continue


            print(
                "Frame received:",
                frame.shape
            )


            #
            # HERE WE WILL CONNECT YOUR
            # EXISTING DROWSINESS PIPELINE
            #


            result = {

                "status":"SAFE",

                "reason":
                "Frame received successfully",

                "alarm":False

            }


            await websocket.send(

                json.dumps(result)

            )


    except websockets.exceptions.ConnectionClosed:

        print(
            "Browser disconnected"
        )



async def main():


    print(
        "WebSocket server running on 8001"
    )


    async with websockets.serve(

        process_camera,

        "0.0.0.0",

        8001

    ):

        await asyncio.Future()



if __name__ == "__main__":

    asyncio.run(main())
