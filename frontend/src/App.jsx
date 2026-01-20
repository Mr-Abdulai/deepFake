import React, { useState, useEffect, useRef } from 'react';
import { Camera, FileVideo, Upload, User, Zap } from 'lucide-react';
import Webcam from 'react-webcam';

// USE 127.0.0.1 to avoid Windows IPv6/localhost issues
const WEBSOCKET_URL = "ws://127.0.0.1:8000";
const API_URL = "http://127.0.0.1:8000";

function App() {
    const [mode, setMode] = useState('file'); // 'file' | 'camera'
    const [status, setStatus] = useState('offline'); // 'offline' | 'online'
    const [sourceFile, setSourceFile] = useState(null);
    const [targetFile, setTargetFile] = useState(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [progress, setProgress] = useState(0);

    // Refs
    const webcamRef = useRef(null);
    const canvasRef = useRef(null); // Used to draw the result
    const wsRef = useRef(null);
    const isProcessingRef = useRef(false);

    // Sync Ref with State
    useEffect(() => {
        isProcessingRef.current = isProcessing;
    }, [isProcessing]);

    // Check Backend Status
    useEffect(() => {
        const check = async () => {
            try {
                await fetch(`${API_URL}/`);
                setStatus('online');
            } catch { setStatus('offline'); }
        }
        check();
        const interval = setInterval(check, 5000);
        return () => clearInterval(interval);
    }, []);

    // Mode Switch
    const handleModeChange = (newMode) => {
        setMode(newMode);
        if (newMode === 'file') {
            // Stop camera processing
            if (wsRef.current) {
                wsRef.current.close();
                wsRef.current = null;
            }
            setIsProcessing(false);
        }
    };

    // --- LOGIC: FILE SWAP ---
    const handleFileSwap = async () => {
        if (!sourceFile || !targetFile) return alert("Please upload both files!");

        setIsProcessing(true);
        setProgress(10);

        const formData = new FormData();
        formData.append('source', sourceFile);
        formData.append('target', targetFile);

        try {
            // Upload
            const uploadRes = await fetch(`${API_URL}/upload`, {
                method: 'POST', body: formData
            });
            const { source_id, target_id } = await uploadRes.json();

            // Connect WS for Progress
            const ws = new WebSocket(`${API_URL.replace('http', 'ws')}/ws`);
            ws.onmessage = (e) => {
                const data = JSON.parse(e.data);
                if (data.progress) setProgress(data.progress);
                if (data.status === 'completed') {
                    setIsProcessing(false);
                    window.open(`${API_URL}/download/${data.output_id}`, '_blank');
                    ws.close();
                }
            };

            // Trigger Process
            await fetch(`${API_URL}/process?source_id=${source_id}&target_id=${target_id}`, { method: 'POST' });

        } catch (err) {
            console.error(err);
            setIsProcessing(false);
            alert("Error starting swap");
        }
    };

    // --- LOGIC: CAMERA SWAP ---
    const handleCameraSwap = async () => {
        // Toggle Stop
        if (isProcessing) {
            setIsProcessing(false);
            if (wsRef.current) {
                wsRef.current.close();
                wsRef.current = null;
            }
            return;
        }

        if (!sourceFile) return alert("Please upload a Source Face first!");

        setIsProcessing(true);

        try {
            // Upload Source First
            const formData = new FormData();
            formData.append('source', sourceFile);
            formData.append('target', sourceFile); // Dummy target
            const uploadRes = await fetch(`${API_URL}/upload`, { method: 'POST', body: formData });
            const { source_id } = await uploadRes.json();

            console.log("Connecting to Camera WS:", `${API_URL.replace('http', 'ws')}/ws-camera/${source_id}`);

            // Connect Camera WS
            const ws = new WebSocket(`${API_URL.replace('http', 'ws')}/ws-camera/${source_id}`);
            wsRef.current = ws;

            ws.onopen = () => {
                console.log("WS Open, starting loop");
                sendFrameLoop(ws);
            };

            ws.onerror = (e) => console.error("WS Error:", e);

            ws.onmessage = async (e) => {
                // Receive Swapped Blob -> Draw to Canvas
                const blob = e.data; // Blob
                if (canvasRef.current && blob instanceof Blob) {
                    const imgBitmap = await createImageBitmap(blob);
                    const ctx = canvasRef.current.getContext('2d');
                    canvasRef.current.width = imgBitmap.width;
                    canvasRef.current.height = imgBitmap.height;
                    ctx.drawImage(imgBitmap, 0, 0);
                }
            };

        } catch (err) {
            console.error(err);
            setIsProcessing(false);
            alert("Failed to start camera mode");
        }
    };

    // Debug State
    const [debugInfo, setDebugInfo] = useState({ state: 'INIT', frames: 0, lastError: '' });

    const dataURItoBlob = (dataURI) => {
        const byteString = atob(dataURI.split(',')[1]);
        const mimeString = dataURI.split(',')[0].split(':')[1].split(';')[0];
        const ab = new ArrayBuffer(byteString.length);
        const ia = new Uint8Array(ab);
        for (let i = 0; i < byteString.length; i++) {
            ia[i] = byteString.charCodeAt(i);
        }
        return new Blob([ab], { type: mimeString });
    };

    const sendFrameLoop = (ws) => {
        // BUG FIX: Check live Ref instead of stale state
        if (!isProcessingRef.current) {
            setDebugInfo(prev => ({ ...prev, state: 'STOPPED' }));
            return;
        }

        const wsState = ws.readyState;

        if (wsState !== WebSocket.OPEN) {
            setDebugInfo(prev => ({ ...prev, state: `WS_CLOSED (${wsState})` }));
            return;
        }

        if (webcamRef.current) {
            const imageSrc = webcamRef.current.getScreenshot();
            if (imageSrc) {
                try {
                    const blob = dataURItoBlob(imageSrc);
                    ws.send(blob);
                    setDebugInfo(prev => ({ ...prev, state: 'SENDING', frames: prev.frames + 1 }));
                } catch (e) {
                    console.error("Frame convert error:", e);
                    setDebugInfo(prev => ({ ...prev, lastError: e.message }));
                }
            } else {
                setDebugInfo(prev => ({ ...prev, state: 'SCREENSHOT_NULL' }));
            }
        } else {
            setDebugInfo(prev => ({ ...prev, state: 'NO_WEBCAM_REF' }));
        }

        // FPS Limit ~15 (66ms)
        setTimeout(() => sendFrameLoop(ws), 66);
    };

    // Clean up
    useEffect(() => {
        return () => {
            if (wsRef.current) wsRef.current.close();
        };
    }, []);


    return (
        <div className="glass-container">
            {/* DEBUG OVERLAY */}
            <div style={{
                position: 'fixed', top: 10, left: 10,
                backgroundColor: 'rgba(0,0,0,0.8)', color: '#0f0',
                padding: '10px', fontSize: '12px', zIndex: 9999,
                fontFamily: 'monospace', pointerEvents: 'none'
            }}>
                <p>Status: {debugInfo.state}</p>
                <p>Frames Sent: {debugInfo.frames}</p>
                <p>Error: {debugInfo.lastError}</p>
            </div>

            <header>
                <h1>OptiSwap</h1>
                <div className={`status-badge ${status}`}>
                    Backend {status === 'online' ? 'Online 🟢' : 'Offline 🔴'}
                </div>
            </header>

            <div className="mode-toggles">
                <button
                    className={`mode-btn ${mode === 'file' ? 'active' : ''}`}
                    onClick={() => handleModeChange('file')}
                >
                    <FileVideo size={18} style={{ marginRight: 8 }} /> File Swap
                </button>
                <button
                    className={`mode-btn ${mode === 'camera' ? 'active' : ''}`}
                    onClick={() => handleModeChange('camera')}
                >
                    <Camera size={18} style={{ marginRight: 8 }} /> Live Camera
                </button>
            </div>

            <div className="upload-section">
                {/* LEFT COLUMN: Source Face */}
                <div className="left-col">
                    <div className="drop-zone" onClick={() => document.getElementById('sourceInput').click()}>
                        {sourceFile ? (
                            <img src={URL.createObjectURL(sourceFile)} className="preview-media" />
                        ) : (
                            <>
                                <User className="icon" size={48} />
                                <h3>Source Face</h3>
                                <p>Click to upload image</p>
                            </>
                        )}
                        <input
                            id="sourceInput" type="file" hidden accept="image/*"
                            onChange={(e) => setSourceFile(e.target.files[0])}
                        />
                    </div>

                    <button
                        className="action-btn"
                        disabled={status === 'offline'}
                        onClick={mode === 'file' ? handleFileSwap : handleCameraSwap}
                    >
                        {mode === 'file' ? (isProcessing ? `Processing ${progress}%...` : 'Start File Swap ⚡') : (isProcessing ? 'Stop Camera ⏹️' : 'Start Camera Swap 🔴')}
                    </button>
                </div>

                {/* RIGHT COLUMN: Dynamic */}
                <div className="right-col">
                    {mode === 'file' ? (
                        <div className="drop-zone" onClick={() => document.getElementById('targetInput').click()}>
                            {targetFile ? (
                                <video src={URL.createObjectURL(targetFile)} className="preview-media" controls />
                            ) : (
                                <>
                                    <FileVideo className="icon" size={48} />
                                    <h3>Target Media</h3>
                                    <p>Click to upload video/image</p>
                                </>
                            )}
                            <input
                                id="targetInput" type="file" hidden accept="image/*,video/*"
                                onChange={(e) => setTargetFile(e.target.files[0])}
                            />
                        </div>
                    ) : (
                        <div className="pip-container">
                            {/* Main Result Canvas */}
                            <div className="pip-main-canvas" style={{ position: 'relative' }}>
                                {/* Canvas for Result */}
                                <canvas ref={canvasRef} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />

                                {!isProcessing && <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', color: '#555' }}>Waiting to start...</div>}
                            </div>

                            {/* PiP Webcam using React-Webcam */}
                            <div className="pip-webcam-wrapper">
                                <Webcam
                                    ref={webcamRef}
                                    audio={false}
                                    screenshotFormat="image/jpeg"
                                    videoConstraints={{ width: 320, height: 240, facingMode: "user" }}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
                                />
                                <span className="pip-webcam-label">You</span>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Background Blobs */}
            <div className="background-blobs">
                <div className="blob blob-1"></div>
                <div className="blob blob-2"></div>
            </div>
        </div>
    );
}

export default App;
