import React, { 
    useEffect, 
    useRef, 
    useState 
} from "react";


function Camera() {


    const videoRef = useRef(null);

    const canvasRef = useRef(null);

    const socketRef = useRef(null);


    const [result, setResult] = useState({

        status: "NORMAL",

        reason: "Waiting for detection...",

        ear: 0,

        mar: 0,

        perclos: 0,

        alarm: false

    });


    const [cameraStatus, setCameraStatus] = useState(
        "Starting Camera..."
    );



    /*
        Browser Alarm
    */
    function playAlarm(){


        const audio = new Audio(
            "/alarm.mp3"
        );


        audio.play()
        .catch(
            err => console.log(err)
        );

    }




    /*
        Connect WebSocket
    */
    useEffect(()=>{


        const ws = new WebSocket(

            "wss://18.61.2.110/ws/drowsiness"

        );


        socketRef.current = ws;



        ws.onopen = ()=>{


            console.log(
                "WebSocket Connected"
            );


        };



        ws.onmessage = (event)=>{


            try{


                const data = JSON.parse(
                    event.data
                );


                console.log(
                    "Detection Result:",
                    data
                );


                setResult(data);



                if(data.alarm === true)
                {

                    playAlarm();

                }



            }
            catch(error)
            {

                console.log(
                    "JSON Error:",
                    error
                );

            }


        };




        ws.onerror = (error)=>{


            console.log(
                "WebSocket Error",
                error
            );


        };




        ws.onclose = ()=>{


            console.log(
                "WebSocket Closed"
            );


        };



        return ()=>{


            ws.close();


        };



    },[]);





    /*
        Start Browser Camera
    */
    useEffect(()=>{


        async function startCamera(){


            try{


                const stream = 
                    await navigator.mediaDevices.getUserMedia({

                        video:true,

                        audio:false

                    });



                videoRef.current.srcObject = stream;



                setCameraStatus(
                    "Camera Connected"
                );



            }
            catch(error)
            {


                console.log(
                    "Camera Error",
                    error
                );


                setCameraStatus(
                    "Camera Access Failed"
                );


            }



        }



        startCamera();



    },[]);





    /*
        Capture frames and send
    */
    useEffect(()=>{


        const interval = setInterval(()=>{


            if(

                videoRef.current &&
                canvasRef.current &&
                socketRef.current &&
                socketRef.current.readyState === WebSocket.OPEN

            )
            {


                const video =
                    videoRef.current;


                const canvas =
                    canvasRef.current;



                canvas.width =
                    video.videoWidth;



                canvas.height =
                    video.videoHeight;




                const ctx =
                    canvas.getContext("2d");



                ctx.drawImage(

                    video,

                    0,

                    0,

                    canvas.width,

                    canvas.height

                );




                canvas.toBlob(

                    blob=>{


                        if(blob)
                        {


                            socketRef.current.send(
                                blob
                            );


                        }


                    },


                    "image/jpeg",

                    0.7

                );



            }



        },100);



        return ()=>{


            clearInterval(interval);


        };



    },[]);






    return (

        <div
            style={{
                background:"#111",
                minHeight:"100vh",
                color:"white",
                padding:"20px",
                textAlign:"center"
            }}
        >



            <h1>
                AI Drowsiness Camera Test
            </h1>



            <video

                ref={videoRef}

                autoPlay

                playsInline

                style={{

                    width:"80%",

                    maxWidth:"900px",

                    borderRadius:"15px"

                }}

            />



            <canvas

                ref={canvasRef}

                style={{
                    display:"none"
                }}

            />





            <h3>

                {cameraStatus}

            </h3>





            <div

                style={{

                    background:

                    result.status === "HIGH RISK"

                    ? "red"

                    :

                    result.status === "WARNING"

                    ? "orange"

                    :

                    "green",


                    padding:"20px",

                    borderRadius:"15px",

                    width:"70%",

                    margin:"20px auto"

                }}

            >


                <h2>

                    {result.status}

                </h2>



                <p>

                    {result.reason}

                </p>


            </div>





            <div

                style={{

                    display:"flex",

                    justifyContent:"center",

                    gap:"20px"

                }}

            >


                <div className="card">

                    EAR

                    <h2>

                        {result.ear}

                    </h2>

                </div>



                <div className="card">

                    MAR

                    <h2>

                        {result.mar}

                    </h2>

                </div>



                <div className="card">

                    PERCLOS

                    <h2>

                        {result.perclos} %

                    </h2>

                </div>



            </div>



        </div>

    );


}



export default Camera;
